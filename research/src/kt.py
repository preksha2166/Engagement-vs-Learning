"""Policy knowledge-tracing model (tag-based GRU, DKT-style) for EdNet.

Event stream per user = final question answers (correct / wrong) + lecture views.
The model predicts P(correct) for a target described only by (tags, part), so it can
score bundles *and* lectures (needed to place every activity in a mastery bucket).

Outputs:
  PROCESSED/split.parquet          user -> fold ('train' | 'test')
  PROCESSED/kt_policy.pt           model weights
  PROCESSED/kt_states.npz          hidden state *before* every activity start (B/L) of every user
  TABLES/kt_metrics.json           test AUC / accuracy
"""
import json
import math
import time

import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from sklearn.metrics import roc_auc_score

from config import PROCESSED, SEED, TABLES

MAX_TAGS = 7
N_TAGS = 302  # tag ids are < 300 in EdNet; 0 is reserved for padding (tags are shifted by +1)
HID = 64
CHUNK = 200

torch.manual_seed(SEED)
np.random.seed(SEED)
torch.set_num_threads(14)


def pad_tags(tags) -> np.ndarray:
    out = np.zeros(MAX_TAGS, dtype=np.int64)
    t = [x + 1 for x in tags][:MAX_TAGS]
    out[: len(t)] = t
    return out


class TagKT(nn.Module):
    def __init__(self):
        super().__init__()
        self.tag_in = nn.Embedding(N_TAGS, 48, padding_idx=0)
        self.part_in = nn.Embedding(8, 16)
        self.type_in = nn.Embedding(3, 16)  # 0 wrong, 1 correct, 2 lecture
        self.gru = nn.GRU(48 + 16 + 16 + 1, HID, batch_first=True)
        self.tag_out = nn.Embedding(N_TAGS, 48, padding_idx=0)
        self.part_out = nn.Embedding(8, 16)
        self.head = nn.Sequential(nn.Linear(HID + 48 + 16 + 1, 64), nn.ReLU(), nn.Linear(64, 1))
        self.diff_w = nn.Parameter(torch.ones(1))  # direct effect of target difficulty (centred logit)

    @staticmethod
    def bag(emb: nn.Embedding, tags: torch.Tensor) -> torch.Tensor:
        e = emb(tags)  # (..., T, D)
        m = (tags > 0).unsqueeze(-1).float()
        return (e * m).sum(-2) / m.sum(-2).clamp(min=1.0)

    def encode(self, tags, part, typ, ql, h0=None):
        x = torch.cat([self.bag(self.tag_in, tags), self.part_in(part), self.type_in(typ), ql.unsqueeze(-1)], -1)
        out, h = self.gru(x, h0)
        return out, h

    def predict(self, h, tags, part, ql):
        z = torch.cat([h, self.bag(self.tag_out, tags), self.part_out(part), ql.unsqueeze(-1)], -1)
        return self.head(z).squeeze(-1) + self.diff_w * ql


def question_logits(resp: pd.DataFrame, train_users: set) -> pd.Series:
    """Centred logit of each question's accuracy among train users (smoothed); 0 = average difficulty."""
    tr = resp[resp.user.isin(train_users)]
    g = tr.groupby("question").correct.agg(["sum", "count"])
    glob = tr.correct.mean()
    p = (g["sum"] + 5 * glob) / (g["count"] + 5)
    return np.log(p / (1 - p)) - np.log(glob / (1 - glob))


def item_difficulty(items: pd.DataFrame) -> np.ndarray:
    """Centred difficulty logit for catalogue items: bundles = mean over their questions; others 0."""
    from config import EDNET_CONTENT
    ql = pd.read_parquet(PROCESSED / "qlogit.parquet").set_index("question").ql
    q = pd.read_csv(EDNET_CONTENT / "questions.csv", usecols=["question_id", "bundle_id"])
    q["ql"] = q.question_id.map(ql).fillna(0.0)
    b = q.groupby("bundle_id").ql.mean()
    return items["item"].map(b).fillna(0.0).to_numpy(np.float32)


def build_streams():
    resp = pd.read_parquet(PROCESSED / "responses.parquet")
    acts = pd.read_parquet(PROCESSED / "activities.parquet")
    split = user_split(acts.user.unique())
    split.to_parquet(PROCESSED / "split.parquet", index=False)
    ql = question_logits(resp, set(split.user[split.fold == "train"]))
    ql.rename("ql").rename_axis("question").reset_index().to_parquet(PROCESSED / "qlogit.parquet", index=False)
    lec = acts[acts.kind == "L"][["user", "start", "tags", "part"]].rename(columns={"start": "ts"})
    lec["typ"] = 2
    lec["ql"] = 0.0
    r = resp[["user", "ts", "tags", "part", "correct", "question"]].rename(columns={"correct": "typ"})
    r["ql"] = r.question.map(ql).fillna(0.0)
    r = r.drop(columns="question")
    ev = pd.concat([r, lec], ignore_index=True).sort_values(["user", "ts"], kind="stable")
    ev["tags_p"] = ev["tags"].map(pad_tags)
    return ev.reset_index(drop=True), acts


def user_split(users: np.ndarray) -> pd.DataFrame:
    rng = np.random.default_rng(SEED)
    u = np.array(sorted(users))
    test = rng.random(len(u)) < 0.4
    return pd.DataFrame({"user": u, "fold": np.where(test, "test", "train")})


def to_arrays(ev: pd.DataFrame):
    tags = np.stack(ev["tags_p"].to_numpy())
    return (tags, ev["part"].to_numpy().clip(0, 7).astype(np.int64), ev["typ"].to_numpy().astype(np.int64),
            ev["ql"].to_numpy().astype(np.float32))


def make_chunks(ev: pd.DataFrame):
    """Fixed-length chunks for training (state is reset at each chunk start)."""
    tags, part, typ, ql = to_arrays(ev)
    users = ev["user"].to_numpy()
    starts = np.r_[0, np.flatnonzero(users[1:] != users[:-1]) + 1, len(users)]
    idx = []
    for a, b in zip(starts[:-1], starts[1:]):
        for s in range(a, b - 1, CHUNK):
            e = min(s + CHUNK + 1, b)
            if e - s >= 3:
                idx.append((s, e))
    return tags, part, typ, ql, idx


def batchify(tags, part, typ, ql, idx_batch):
    L = max(e - s for s, e in idx_batch)
    B = len(idx_batch)
    T = np.zeros((B, L, MAX_TAGS), np.int64)
    P = np.zeros((B, L), np.int64)
    Y = np.zeros((B, L), np.int64)
    M = np.zeros((B, L), np.float32)
    D = np.zeros((B, L), np.float32)
    for i, (s, e) in enumerate(idx_batch):
        n = e - s
        T[i, :n] = tags[s:e]
        P[i, :n] = part[s:e]
        Y[i, :n] = typ[s:e]
        M[i, :n] = 1
        D[i, :n] = ql[s:e]
    return map(torch.from_numpy, (T, P, Y, D, M))


def step_loss(model, T, P, Y, D, M):
    out, _ = model.encode(T[:, :-1], P[:, :-1], Y[:, :-1], D[:, :-1])
    logit = model.predict(out, T[:, 1:], P[:, 1:], D[:, 1:])
    target = Y[:, 1:]
    mask = M[:, 1:] * (target < 2).float()  # only score question answers
    loss = nn.functional.binary_cross_entropy_with_logits(logit, target.clamp(max=1).float(), reduction="none")
    return (loss * mask).sum() / mask.sum().clamp(min=1), logit, target, mask


def main() -> None:
    t0 = time.time()
    ev, acts = build_streams()
    split = pd.read_parquet(PROCESSED / "split.parquet")
    fold = dict(zip(split.user, split.fold))
    ev["fold"] = ev.user.map(fold)
    tr, te = ev[ev.fold == "train"], ev[ev.fold == "test"]
    print(f"events train {len(tr):,} test {len(te):,}  ({time.time()-t0:.0f}s)")

    model = TagKT()
    opt = torch.optim.Adam(model.parameters(), lr=2e-3)
    tags, part, typ, ql, idx = make_chunks(tr)
    ttags, tpart, ttyp, tql, tidx = make_chunks(te)
    rng = np.random.default_rng(SEED)
    tidx_eval = [tidx[i] for i in rng.choice(len(tidx), size=min(4000, len(tidx)), replace=False)]

    def evaluate():
        model.eval()
        ps, ys = [], []
        with torch.no_grad():
            for b in range(0, len(tidx_eval), 256):
                T, P, Y, D, M = batchify(ttags, tpart, ttyp, tql, tidx_eval[b:b + 256])
                _, logit, target, mask = step_loss(model, T, P, Y, D, M)
                m = mask.bool()
                ps.append(torch.sigmoid(logit[m]).numpy())
                ys.append(target[m].numpy())
        model.train()
        p, y = np.concatenate(ps), np.concatenate(ys)
        return roc_auc_score(y, p), float(((p > 0.5) == y).mean())

    BS = 128
    for epoch in range(4):
        order = rng.permutation(len(idx))
        tot, n = 0.0, 0
        for b in range(0, len(order), BS):
            T, P, Y, D, M = batchify(tags, part, typ, ql, [idx[i] for i in order[b:b + BS]])
            loss, *_ = step_loss(model, T, P, Y, D, M)
            opt.zero_grad()
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            tot += loss.item()
            n += 1
        auc, acc = evaluate()
        print(f"epoch {epoch} loss {tot/n:.4f} test AUC {auc:.4f} acc {acc:.4f} ({time.time()-t0:.0f}s)")

    torch.save(model.state_dict(), PROCESSED / "kt_policy.pt")
    json.dump({"test_auc": auc, "test_acc": acc, "n_train_events": len(tr), "n_test_events": len(te)},
              open(TABLES / "kt_metrics.json", "w"), indent=2)

    # Hidden state before each B/L activity start, for every user (full sequences, no chunking).
    model.eval()
    acts_bl = acts[acts.kind.isin(["B", "L"])][["user", "act_idx", "start"]].sort_values(["user", "start"])
    all_tags, all_part, all_typ, all_ql = to_arrays(ev)
    ev_users = ev["user"].to_numpy()
    ev_ts = ev["ts"].to_numpy()
    starts = np.r_[0, np.flatnonzero(ev_users[1:] != ev_users[:-1]) + 1, len(ev_users)]
    ubound = {ev_users[a]: (a, b) for a, b in zip(starts[:-1], starts[1:])}
    H_list, key_user, key_act = [], [], []
    with torch.no_grad():
        for u, g in acts_bl.groupby("user", sort=False):
            if u not in ubound:
                continue
            a, b = ubound[u]
            out, _ = model.encode(torch.from_numpy(all_tags[a:b])[None], torch.from_numpy(all_part[a:b])[None],
                                  torch.from_numpy(all_typ[a:b])[None], torch.from_numpy(all_ql[a:b])[None])
            out = out[0].numpy()
            hs = np.vstack([np.zeros((1, HID), np.float32), out])  # hs[k] = state after k events
            k = np.searchsorted(ev_ts[a:b], g["start"].to_numpy(), side="left")  # events strictly before start
            H_list.append(hs[k].astype(np.float16))
            key_user.append(np.full(len(g), u, np.int64))
            key_act.append(g["act_idx"].to_numpy())
    np.savez_compressed(PROCESSED / "kt_states.npz", H=np.vstack(H_list), user=np.concatenate(key_user),
                        act=np.concatenate(key_act))
    print(f"saved states for {sum(len(x) for x in key_user):,} activities ({time.time()-t0:.0f}s)")


if __name__ == "__main__":
    main()
