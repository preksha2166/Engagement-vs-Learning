"""Reproduction of the patented hybrid recommender (recommendation module 106) on EdNet,
plus baselines, evaluated as next-activity prediction on test-user decisions.

Patent components implemented (claims 1-4):
  CF   : matrix factorisation via SVD on user-item interactions (train users), item-based fold-in
  CB   : TF-IDF over item metadata (concept tags, part, format) + cosine similarity to the user profile
  PREF : user preference-based ranking, 60% interaction count + 40% time spent per content type,
         exponential recency decay
  CLU  : K-Means engagement cluster -> cluster-level item popularity ("clustering insights")
  LEVEL: beginner / intermediate / advanced from recent quiz scores (<50, 50-80, >80) -> difficulty match
  STYLE: visual vs textual learner -> format boost
  Weights over CF/CB/PREF/CLU are adjusted dynamically from recent interactions.

Free parameters the patent leaves open are fixed here and reported in the paper.

Outputs: TABLES/hybrid_ranking.csv, PROCESSED/hybrid_policies.parquet
  (top-1 / top-10 arm distribution of each recommender at every test decision)
"""
import json
import time

import numpy as np
import pandas as pd
import torch
from scipy.signal import lfilter
from scipy.sparse import csr_matrix
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer

from config import PROCESSED, SEED, TABLES
from decisions import BUCKETS
from kt import TagKT, item_difficulty, pad_tags

import os

# Defaults below; environment variables override them for the sensitivity analysis.
K_SVD = 32
HALF_LIFE = float(os.environ.get("HYB_HALF_LIFE", 50))   # recency decay half-life, in activities
BASE_W = np.array([float(x) for x in os.environ.get("HYB_BASE_W", "0.4,0.3,0.2,0.1").split(",")])  # CF,CB,PREF,CLU
DYN_TEMP = float(os.environ.get("HYB_DYN_TEMP", 0.1))     # sharpness of dynamic re-weighting
DYN_EMA = 0.3             # how fast weights follow recent interactions
LEVEL_BOOST = float(os.environ.get("HYB_LEVEL_BOOST", 0.5))  # in z-score units
STYLE_BOOST = float(os.environ.get("HYB_STYLE_BOOST", 0.3))
USER_FRAC = float(os.environ.get("HYB_USER_FRAC", 1.0))   # fraction of test users (sensitivity runs)
TAG = os.environ.get("HYB_TAG", "")                       # output-file suffix
TOPK = 10


def zrow(S: np.ndarray) -> np.ndarray:
    return (S - S.mean(1, keepdims=True)) / (S.std(1, keepdims=True) + 1e-9)


def ema_before(X: np.ndarray, alpha: float, rows: np.ndarray) -> np.ndarray:
    """Exponentially decayed running sum of rows, value *before* each requested row."""
    Y = lfilter([1.0], [1.0, -alpha], X, axis=0).astype(np.float32)
    Y = np.vstack([np.zeros((1, X.shape[1]), np.float32), Y[:-1]])
    return Y[rows]


def main() -> None:
    t0 = time.time()
    acts = pd.read_parquet(PROCESSED / "activities.parquet",
                           columns=["user", "act_idx", "start", "item", "kind", "duration_s"])
    items = pd.read_parquet(PROCESSED / "items.parquet")
    dec = pd.read_parquet(PROCESSED / "decisions.parquet",
                          columns=["dec_id", "user", "fold", "act_idx", "start", "item", "level", "cluster",
                                   "visual_share"])
    resp = pd.read_parquet(PROCESSED / "responses.parquet", columns=["user", "question", "correct"])
    split = pd.read_parquet(PROCESSED / "split.parquet")
    fold = dict(zip(split.user, split.fold))

    cat = items[items.kind.isin(["B", "L"])].reset_index(drop=True)
    N = len(cat)
    iidx = {it: i for i, it in enumerate(cat.item)}
    is_lec = (cat.kind == "L").to_numpy()
    acts = acts[acts.kind.isin(["B", "L"]) & acts.item.isin(iidx)].copy()
    acts["ii"] = acts.item.map(iidx)
    acts["fold"] = acts.user.map(fold)
    tr = acts[acts.fold == "train"]

    # ---------- CF: SVD on train user x item (log counts) ----------
    uids = {u: i for i, u in enumerate(tr.user.unique())}
    cnt = tr.groupby(["user", "ii"]).size().reset_index(name="c")
    X = csr_matrix((np.log1p(cnt.c), (cnt.user.map(uids), cnt.ii)), shape=(len(uids), N))
    svd = TruncatedSVD(n_components=K_SVD, random_state=SEED).fit(X)
    V = (svd.components_.T * np.sqrt(svd.singular_values_)).astype(np.float32)  # N x k
    print(f"SVD done, explained var {svd.explained_variance_ratio_.sum():.3f} ({time.time()-t0:.0f}s)")

    # ---------- CB: TF-IDF over item metadata ----------
    docs = [" ".join([f"tag{t}" for t in tags] + [f"part{p}", f"kind{k}"])
            for tags, p, k in zip(cat.tags, cat.part, cat.kind)]
    tfidf = TfidfVectorizer(token_pattern=r"\S+").fit(docs)
    Ti = tfidf.transform(docs).toarray().astype(np.float32)  # rows L2-normalised
    F = Ti.shape[1]

    # ---------- popularity, cluster popularity, item difficulty ----------
    pop = np.log1p(np.bincount(tr.ii, minlength=N)).astype(np.float32)
    trd = dec[dec.fold == "train"]
    trd = trd[trd.item.isin(iidx)]
    clu_pop = np.zeros((4, N), np.float32)
    for c in range(4):
        clu_pop[c] = np.log1p(np.bincount(trd[trd.cluster == c].item.map(iidx), minlength=N))
    qacc = resp[resp.user.map(fold) == "train"].groupby("question").correct.mean()
    q = pd.read_csv(__import__("config").EDNET_CONTENT / "questions.csv", usecols=["question_id", "bundle_id"])
    q["acc"] = q.question_id.map(qacc)
    bacc = q.groupby("bundle_id").acc.mean()
    del resp, q
    import gc; gc.collect()
    diff = cat.item.map(bacc).to_numpy(dtype=float)
    band = np.full(N, -1)
    band[diff >= 0.75] = 0  # easy -> beginner
    band[(diff >= 0.55) & (diff < 0.75)] = 1
    band[diff < 0.55] = 2   # hard -> advanced

    # ---------- per test user: scores at every sampled decision ----------
    alpha = 0.5 ** (1 / HALF_LIFE)
    te_dec = dec[dec.fold == "test"].copy()
    te_acts = acts[acts.fold == "test"]
    if USER_FRAC < 1.0:
        us = te_acts.user.unique()
        keep = set(np.random.default_rng(SEED).choice(us, int(len(us) * USER_FRAC), replace=False))
        te_acts = te_acts[te_acts.user.isin(keep)]
    variants = ["pop", "cf", "cb", "pref", "clu", "hybrid_fixed", "patented"]
    hits = {v: [] for v in variants}
    ndcg = {v: [] for v in variants}
    mrr = {v: [] for v in variants}
    tops = {v: [] for v in variants}
    row_ids = []
    dyn_w_log = []
    disc = 1 / np.log2(np.arange(2, TOPK + 2))

    def score_metrics(name, S, target):
        # rank of the target among all items (1 = best)
        st = S[np.arange(len(target)), target][:, None]
        rank = (S > st).sum(1) + 1
        hits[name].append(rank <= TOPK)
        ndcg[name].append(np.where(rank <= TOPK, 1 / np.log2(rank + 1), 0.0))
        mrr[name].append(1 / rank)

    dec_by_user = dict(tuple(te_dec.groupby("user", sort=False)))
    for n_u, (u, g) in enumerate(te_acts.groupby("user", sort=False)):
        d = dec_by_user.get(u)
        if d is None:
            continue
        g = g.sort_values("start")
        pos = {a: i for i, a in enumerate(g.act_idx)}
        d = d[d.act_idx.isin(pos)].sort_values("start")
        if len(d) == 0:
            continue
        rows = np.array([pos[a] for a in d.act_idx])
        ii = g.ii.to_numpy()
        onehot_cf = V[ii]
        onehot_cb = Ti[ii]
        lec = is_lec[ii].astype(np.float32)
        dur = g.duration_s.to_numpy(np.float32)
        kind_feats = np.c_[1 - lec, lec, (1 - lec) * dur, lec * dur]
        S_cf = ema_before(onehot_cf, alpha, rows)
        S_cb = ema_before(onehot_cb, alpha, rows)
        S_kind = ema_before(kind_feats, alpha, rows)
        cf = S_cf @ V.T
        prof = S_cb / (np.linalg.norm(S_cb, axis=1, keepdims=True) + 1e-9)
        cb = prof @ Ti.T
        cnt_share = (S_kind[:, :2] + 1e-3) / (S_kind[:, :2].sum(1, keepdims=True) + 2e-3)
        time_share = (S_kind[:, 2:] + 1e-3) / (S_kind[:, 2:].sum(1, keepdims=True) + 2e-3)
        pref_kind = 0.6 * cnt_share + 0.4 * time_share          # (d, 2) for [B, L]
        pref = pref_kind[:, is_lec.astype(int)] + 0.01 * pop[None]   # tie-break within type by popularity
        clu = clu_pop[d.cluster.to_numpy()]
        Z = [zrow(cf), zrow(cb), zrow(pref), zrow(clu)]
        Z = [z.astype(np.float32) for z in Z]
        boost = (LEVEL_BOOST * (band[None, :] == d.level.to_numpy()[:, None])).astype(np.float32)
        visual = (d.visual_share.to_numpy() > 0.5)[:, None]
        boost = boost + np.float32(STYLE_BOOST) * np.where(visual, is_lec[None, :], ~is_lec[None, :])
        target = d.item.map(iidx).to_numpy()

        fixed = sum(w * z for w, z in zip(BASE_W, Z)) + boost
        # dynamic weights: follow each component's percentile for the items the user actually chose
        ema = np.full(4, 0.5)
        dyn = np.empty_like(fixed)
        for j in range(len(d)):
            w = BASE_W * np.exp((ema - 0.5) / DYN_TEMP)
            w = w / w.sum()
            dyn[j] = sum(w[k] * Z[k][j] for k in range(4)) + boost[j]
            dyn_w_log.append(w)
            pct = np.array([(Z[k][j] < Z[k][j, target[j]]).mean() for k in range(4)])
            ema = (1 - DYN_EMA) * ema + DYN_EMA * pct

        S_all = {"pop": np.repeat(pop[None], len(d), 0), "cf": cf, "cb": cb, "pref": pref, "clu": clu,
                 "hybrid_fixed": fixed, "patented": dyn}
        for name, S in S_all.items():
            score_metrics(name, S, target)
        for name in tops:
            tops[name].append(np.argpartition(-S_all[name], TOPK, axis=1)[:, :TOPK].astype(np.int32))
        row_ids.append(d.dec_id.to_numpy())
        if n_u % 1000 == 0:
            print(f"  user {n_u:,} ({time.time()-t0:.0f}s)")

    res = pd.DataFrame({
        v: {"HR@10": np.concatenate(hits[v]).mean(), "NDCG@10": np.concatenate(ndcg[v]).mean(),
            "MRR": np.concatenate(mrr[v]).mean()} for v in variants}).T
    res.index.name = "recommender"
    res.to_csv(TABLES / f"hybrid_ranking{TAG}.csv")
    print(res.round(4))
    json.dump({"mean_dynamic_weights_CF_CB_PREF_CLU": np.mean(dyn_w_log, 0).tolist(),
               "params": {"K_SVD": K_SVD, "HALF_LIFE": HALF_LIFE, "BASE_W": BASE_W.tolist(),
                          "DYN_TEMP": DYN_TEMP, "DYN_EMA": DYN_EMA, "LEVEL_BOOST": LEVEL_BOOST,
                          "STYLE_BOOST": STYLE_BOOST}},
              open(TABLES / f"hybrid_params{TAG}.json", "w"), indent=2)

    # ---------- arms chosen by each recommender (via policy-KT mastery of recommended items) ----------
    dec_ids = np.concatenate(row_ids)
    Hall = np.load(PROCESSED / "decision_H.npy").astype(np.float32)
    Hd = Hall[dec.set_index("dec_id").index.get_indexer(dec_ids)]
    model = TagKT()
    model.load_state_dict(torch.load(PROCESSED / "kt_policy.pt"))
    model.eval()
    Tcat = torch.from_numpy(np.stack(cat.tags.map(pad_tags).to_numpy()))
    Pcat = torch.from_numpy(cat.part.to_numpy().clip(0, 7).astype(np.int64))
    Dcat = torch.from_numpy(item_difficulty(cat))
    out = {"dec_id": dec_ids}
    for name, tl in tops.items():
        top = np.vstack(tl)  # (n, 10)
        probs = np.zeros((len(top), 6))
        with torch.no_grad():
            for b in range(0, len(top), 50_000):
                tb = top[b:b + 50_000]
                h = torch.from_numpy(Hd[b:b + 50_000]).repeat_interleave(TOPK, 0)
                it = torch.from_numpy(tb.ravel())
                m = torch.sigmoid(model.predict(h, Tcat[it], Pcat[it], Dcat[it])).numpy().reshape(tb.shape)
                arm = np.where(is_lec[tb], 3, 0) + np.digitize(m, BUCKETS)
                for k in range(6):
                    probs[b:b + 50_000, k] = (arm == k).mean(1)
        out.update({f"{name}_p{k}": probs[:, k] for k in range(6)})
    pd.DataFrame(out).to_parquet(PROCESSED / f"hybrid_policies{TAG}.parquet", index=False)
    print(f"done ({time.time()-t0:.0f}s)")


if __name__ == "__main__":
    main()
