"""Build the logged-bandit decision table for EdNet.

A *decision* is the start of a question bundle (B) or lecture (L).
  context x : learner history features + patent signals + compressed KT state
  arm a     : format (B / L) x difficulty relative to current mastery (hard / mid / easy)
  rewards   : E (engagement, patent-style 60% count / 40% time) and
              L (learning: future same-concept correctness minus an independent
                 PFA evaluator's expectation formed *before* the decision)

Outputs:
  PROCESSED/decisions.parquet, PROCESSED/decision_H.npy (KT state, aligned rows)
  PROCESSED/pfa.json, TABLES/decisions_summary.json
"""
import json

import numpy as np
import pandas as pd
import torch
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA
from sklearn.linear_model import LogisticRegression

from config import LEVEL_HIGH, LEVEL_LOW, PROCESSED, SEED, TABLES
from kt import TagKT, item_difficulty, pad_tags

WEEK_MS = 7 * 24 * 3600 * 1000
MAX_DEC_PER_USER = 100
WARMUP = 10
BUCKETS = (0.55, 0.75)  # predicted P(correct): <0.55 hard, 0.55-0.75 mid, >0.75 easy
ARM_NAMES = ["Q-hard", "Q-mid", "Q-easy", "L-weak", "L-mid", "L-strong"]


def history_features(acts: pd.DataFrame) -> pd.DataFrame:
    a = acts.sort_values(["user", "start"], kind="stable").copy()
    g = a.groupby("user")
    a["is_B"] = (a.kind == "B").astype(int)
    a["is_L"] = (a.kind == "L").astype(int)
    a["is_E"] = (a.kind == "E").astype(int)
    a["dur_L"] = a.duration_s * a.is_L
    a["dur_E"] = a.duration_s * a.is_E
    a["dur_B"] = a.duration_s * a.is_B
    for c in ["is_B", "is_L", "is_E", "dur_L", "dur_E", "dur_B", "n_q", "n_correct"]:
        a["cum_" + c] = g[c].cumsum() - a[c]  # strictly before this activity
    a["n_prev_BL"] = a.cum_is_B + a.cum_is_L
    a["log_n_prev"] = np.log1p(a.n_prev_BL)
    a["acc_cum"] = (a.cum_n_correct + 1) / (a.cum_n_q + 2)
    a["lecture_ratio"] = (a.cum_is_L + 0.1) / (a.n_prev_BL + 1)
    # Patent "visual vs textual learner": share of study time on video lectures vs text explanations.
    a["visual_share"] = (a.cum_dur_L + 1) / (a.cum_dur_L + a.cum_dur_E + 2)
    a["mean_dur_B"] = (a.cum_dur_B + 30) / (a.cum_is_B + 1)
    prev_start = g["start"].shift(1)
    a["log_gap_s"] = np.log1p(((a.start - prev_start) / 1000).fillna(1e6).clip(0, 1e7))
    a["days_active"] = (a.start - g["start"].transform("min")) / 86_400_000
    a["log_days_active"] = np.log1p(a.days_active)
    # Patent level: score on recent quizzes (last 5 bundles) -> beginner / intermediate / advanced.
    b = a[a.kind == "B"].copy()
    b["score"] = np.where(b.n_q > 0, b.n_correct / b.n_q.clip(lower=1), np.nan)
    b["recent_score"] = b.groupby("user")["score"].transform(
        lambda s: s.shift(1).rolling(5, min_periods=1).mean())
    a = a.merge(b[["user", "act_idx", "recent_score"]], on=["user", "act_idx"], how="left")
    a["recent_score"] = a.groupby("user")["recent_score"].ffill().fillna(0.65)
    pct = a.recent_score * 100
    a["level"] = np.where(pct < LEVEL_LOW, 0, np.where(pct > LEVEL_HIGH, 2, 1))
    # Session-level engagement: activities that follow this one within the same session.
    a["is_BL"] = a.is_B + a.is_L
    a["sess_BL_total"] = a.groupby(["user", "session"])["is_BL"].transform("sum")
    a["sess_BL_upto"] = a.groupby(["user", "session"])["is_BL"].cumsum()
    a["n_after_sess"] = a.sess_BL_total - a.sess_BL_upto
    return a


def explode_tags(df: pd.DataFrame, cols) -> pd.DataFrame:
    x = df[cols + ["tags"]].copy()
    x["tags"] = x["tags"].map(list)
    x = x.explode("tags").dropna(subset=["tags"]).rename(columns={"tags": "tag"})
    x["tag"] = x["tag"].astype(np.int64)
    return x


def pfa_tables(resp: pd.DataFrame, acts: pd.DataFrame, fold: dict):
    """Per (response, tag) rows with success/fail/lecture counts strictly before the response."""
    R = explode_tags(resp, ["user", "ts", "question", "correct"])
    R = R.sort_values(["user", "tag", "ts"], kind="stable")
    g = R.groupby(["user", "tag"])
    R["succ_b"] = g["correct"].cumsum() - R["correct"]
    R["fail_b"] = g.cumcount() - R["succ_b"]
    Lx = explode_tags(acts[acts.kind == "L"].rename(columns={"start": "ts"}), ["user", "ts"])
    Lx = Lx.sort_values(["user", "tag", "ts"], kind="stable")
    Lx["lect_cum"] = Lx.groupby(["user", "tag"]).cumcount() + 1
    R = R.sort_values("ts", kind="stable")
    Lx = Lx.sort_values("ts", kind="stable")
    R = pd.merge_asof(R, Lx[["user", "tag", "ts", "lect_cum"]], on="ts", by=["user", "tag"],
                      direction="backward", allow_exact_matches=False)
    R["lect_b"] = R["lect_cum"].fillna(0)
    R = R.drop(columns="lect_cum")
    R["fold"] = R.user.map(fold)
    return R, Lx


def main() -> None:
    acts = pd.read_parquet(PROCESSED / "activities.parquet")
    resp = pd.read_parquet(PROCESSED / "responses.parquet")
    split = pd.read_parquet(PROCESSED / "split.parquet")
    fold = dict(zip(split.user, split.fold))

    # ---------- question difficulty (train users only) and PFA evaluator ----------
    qdiff = resp[resp.user.map(fold) == "train"].groupby("question")["correct"].agg(["sum", "count"])
    qacc = ((qdiff["sum"] + 2) / (qdiff["count"] + 3)).to_dict()
    glob = resp.correct.mean()

    R, Lx = pfa_tables(resp, acts, fold)
    R["qlogit"] = R.question.map(qacc).fillna(glob).pipe(lambda p: np.log(p / (1 - p)))
    feats = lambda df: np.c_[np.log1p(df.succ_b), np.log1p(df.fail_b), np.log1p(df.lect_b), df.qlogit]
    tr = R[R.fold == "train"].sample(n=min(3_000_000, (R.fold == "train").sum()), random_state=SEED)
    pfa = LogisticRegression(C=1.0, max_iter=500).fit(feats(tr), tr.correct)
    te = R[R.fold == "test"]
    from sklearn.metrics import roc_auc_score
    pfa_auc = roc_auc_score(te.correct, pfa.predict_proba(feats(te))[:, 1])
    json.dump({"coef": pfa.coef_.ravel().tolist(), "intercept": float(pfa.intercept_[0]),
               "test_auc": pfa_auc, "features": ["log1p_succ", "log1p_fail", "log1p_lect", "qlogit"]},
              open(PROCESSED / "pfa.json", "w"), indent=2)
    print(f"PFA evaluator test AUC {pfa_auc:.4f}  coef {pfa.coef_.ravel().round(3)}")

    # ---------- history features and decision sampling ----------
    a = history_features(acts)
    dec = a[a.kind.isin(["B", "L"])].copy()
    dec["bl_idx"] = dec.groupby("user").cumcount()
    dec = dec[dec.bl_idx >= WARMUP]
    dec["_r"] = np.random.default_rng(SEED).random(len(dec))
    dec = dec[dec.groupby("user")["_r"].rank(method="first") <= MAX_DEC_PER_USER].drop(columns="_r")
    dec = dec.sort_values(["user", "start"]).reset_index(drop=True)
    dec["fold"] = dec.user.map(fold)
    dec["dec_id"] = np.arange(len(dec))
    print(f"decisions: {len(dec):,} ({dec.fold.value_counts().to_dict()})")

    # ---------- KT state, mastery of the chosen activity, arm ----------
    st = np.load(PROCESSED / "kt_states.npz")
    key = pd.DataFrame({"user": st["user"], "act_idx": st["act"], "row": np.arange(len(st["user"]))})
    dec = dec.merge(key, on=["user", "act_idx"], how="inner")
    H = st["H"][dec.row.to_numpy()].astype(np.float32)
    model = TagKT()
    model.load_state_dict(torch.load(PROCESSED / "kt_policy.pt"))
    model.eval()
    with torch.no_grad():
        T = torch.from_numpy(np.stack(dec.tags.map(pad_tags).to_numpy()))
        P = torch.from_numpy(dec.part.to_numpy().clip(0, 7).astype(np.int64))
        Dq = torch.from_numpy(item_difficulty(dec))
        p = []
        for b in range(0, len(dec), 100_000):
            p.append(torch.sigmoid(model.predict(torch.from_numpy(H[b:b + 100_000]), T[b:b + 100_000],
                                                 P[b:b + 100_000], Dq[b:b + 100_000])).numpy())
    dec["mastery_item"] = np.concatenate(p)
    bucket = np.digitize(dec.mastery_item, BUCKETS)  # 0 hard/weak, 1 mid, 2 easy/strong
    dec["arm"] = np.where(dec.kind == "B", 0, 3) + bucket

    # ---------- engagement reward (patent preference score: 60% count, 40% time) ----------
    dec["E"] = 0.6 * dec.n_after_sess.clip(upper=20) / 20 + 0.4 * dec.duration_s.clip(upper=600) / 600

    # ---------- learning reward ----------
    D0 = explode_tags(dec, ["dec_id", "user", "start", "end"])
    Rf = R[["user", "tag", "ts", "question", "correct", "succ_b", "fail_b", "lect_b", "qlogit"]]
    Rf = Rf.sort_values("ts", kind="stable")
    cnt = Rf[["user", "tag", "ts", "correct", "succ_b", "fail_b"]].rename(columns={"correct": "c_last"})
    Lc = Lx[["user", "tag", "ts", "lect_cum"]]

    def future_gain(delay_ms: int) -> pd.DataFrame:
        """First same-tag answer at least `delay_ms` after the activity ends (within 7 days of that point),
        scored against the PFA expectation formed with information available before the decision."""
        D = D0.copy()
        D["from"] = D["end"] + delay_ms
        D = D.sort_values("from", kind="stable")
        fut = pd.merge_asof(D, Rf[["user", "tag", "ts", "question", "correct", "qlogit"]].rename(columns={"ts": "fts"}),
                            left_on="from", right_on="fts", by=["user", "tag"], direction="forward",
                            allow_exact_matches=False, tolerance=WEEK_MS)
        fut = fut.sort_values("start", kind="stable")
        fut = pd.merge_asof(fut, cnt, left_on="start", right_on="ts", by=["user", "tag"], direction="backward",
                            allow_exact_matches=False)
        fut["succ_d"] = (fut.succ_b + fut.c_last).fillna(0)
        fut["fail_d"] = (fut.fail_b + (1 - fut.c_last)).fillna(0)
        fut = pd.merge_asof(fut, Lc, left_on="start", right_on="ts", by=["user", "tag"], direction="backward",
                            allow_exact_matches=False, suffixes=("", "_l"))
        fut["lect_d"] = fut.lect_cum.fillna(0)
        m = fut.correct.notna()
        X = np.c_[np.log1p(fut.succ_d), np.log1p(fut.fail_d), np.log1p(fut.lect_d), fut.qlogit.fillna(0)]
        fut["p_before"] = pfa.predict_proba(X)[:, 1]
        fut["gain"] = np.where(m, fut.correct - fut.p_before, np.nan)
        fut["gap_h"] = (fut.fts - fut.end) / 3.6e6
        return fut[m].groupby("dec_id").agg(L_resid=("gain", "mean"), L_raw=("correct", "mean"),
                                            n_future=("gain", "size"), gap_h=("gap_h", "median"))

    agg = future_gain(0)
    dec = dec.merge(agg, on="dec_id", how="left")
    dec["has_future"] = dec.L_resid.notna().astype(int)
    dec["L"] = dec.L_resid.fillna(0.0)  # no observed follow-up => no measured gain (conservative)
    agg24 = future_gain(24 * 3600 * 1000)[["L_resid", "gap_h"]].rename(columns={"L_resid": "L24_resid",
                                                                                 "gap_h": "gap24_h"})
    dec = dec.merge(agg24, on="dec_id", how="left")
    dec["has_future24"] = dec.L24_resid.notna().astype(int)
    dec["L24"] = dec.L24_resid.fillna(0.0)

    # ---------- patent K-Means engagement clusters (fit on train) ----------
    eng_cols = ["lecture_ratio", "visual_share", "log_n_prev", "acc_cum", "mean_dur_B", "log_gap_s",
                "sess_pos", "log_days_active"]
    Z = dec[eng_cols].to_numpy(float)
    mu, sd = Z[dec.fold == "train"].mean(0), Z[dec.fold == "train"].std(0) + 1e-9
    km = KMeans(n_clusters=4, n_init=5, random_state=SEED).fit((Z[dec.fold == "train"] - mu) / sd)
    dec["cluster"] = km.predict((Z - mu) / sd)

    # ---------- compressed KT state ----------
    pca = PCA(n_components=8, random_state=SEED).fit(H[dec.fold.to_numpy() == "train"])
    Hp = pca.transform(H)
    for i in range(8):
        dec[f"h{i}"] = Hp[:, i]

    keep = ["dec_id", "user", "fold", "act_idx", "start", "end", "item", "kind", "source", "part", "tags",
            "duration_s", "n_q", "n_correct", "session", "sess_pos", "n_after_sess",
            "log_n_prev", "acc_cum", "lecture_ratio", "visual_share", "mean_dur_B", "log_gap_s",
            "log_days_active", "recent_score", "level", "cluster", "mastery_item", "arm",
            "E", "L", "L_resid", "L_raw", "has_future", "n_future", "gap_h", "L24", "L24_resid", "has_future24"] + [f"h{i}" for i in range(8)]
    dec = dec[keep]
    dec.to_parquet(PROCESSED / "decisions.parquet", index=False)
    np.save(PROCESSED / "decision_H.npy", H.astype(np.float16))

    summ = {
        "n_decisions": int(len(dec)), "n_users": int(dec.user.nunique()),
        "fold_counts": dec.fold.value_counts().to_dict(),
        "arm_share": {ARM_NAMES[k]: float(v) for k, v in dec.arm.value_counts(normalize=True).sort_index().items()},
        "has_future_rate": float(dec.has_future.mean()),
        "E_mean_by_arm": {ARM_NAMES[k]: float(v) for k, v in dec.groupby("arm").E.mean().items()},
        "L_mean_by_arm": {ARM_NAMES[k]: float(v) for k, v in dec.groupby("arm").L.mean().items()},
        "L24_mean_by_arm": {ARM_NAMES[k]: float(v) for k, v in dec.groupby("arm").L24.mean().items()},
        "median_followup_gap_h_by_arm": {ARM_NAMES[k]: float(v) for k, v in dec.groupby("arm").gap_h.median().items()},
        "has_future24_rate": float(dec.has_future24.mean()),
        "corr_E_L": float(np.corrcoef(dec.E, dec.L)[0, 1]),
        "pfa_test_auc": pfa_auc,
        "level_share": dec.level.value_counts(normalize=True).sort_index().to_dict(),
    }
    json.dump(summ, open(TABLES / "decisions_summary.json", "w"), indent=2, default=float)
    print(json.dumps(summ, indent=2, default=float))


if __name__ == "__main__":
    main()
