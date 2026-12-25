"""Which behaviour-model family gives unbiased importance weights? (semi-synthetic, known truth)

Compares gradient boosting (main), gradient boosting + isotonic calibration, and multinomial logistic
regression as the propensity model, holding the outcome models fixed.
Output: TABLES/semisynth_calibration.csv
"""
import time

import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from config import PROCESSED, SEED, TABLES
from ope import (CONTEXT, N_ARMS, PROP_FLOOR, X_of, contributions, fit_behavior, fit_outcome, greedy_policy,
                 predict_behavior, predict_outcome, prepare)

N_CTX, REPS = 120_000, 3


def probs(clf, X):
    P = np.zeros((len(X), N_ARMS)); P[:, clf.classes_] = clf.predict_proba(X)
    P = np.clip(P, PROP_FLOOR, None)
    return P / P.sum(1, keepdims=True)


def main() -> None:
    t0 = time.time()
    dec = prepare(pd.read_parquet(PROCESSED / "decisions.parquet"))
    hyb = pd.read_parquet(PROCESSED / "hybrid_policies.parquet").set_index("dec_id")
    tr = dec[dec.fold == "train"].reset_index(drop=True)
    te = dec[(dec.fold == "test") & dec.dec_id.isin(hyb.index)].sample(n=N_CTX, random_state=SEED).reset_index(drop=True)
    Xtr, atr, Xte = X_of(tr), tr.arm.to_numpy(), X_of(te)
    mu = predict_behavior(fit_behavior(Xtr, atr, SEED), Xte)
    mL = fit_outcome(Xtr, atr, tr.L.to_numpy(), SEED)
    fL = predict_outcome(mL, Xte, tr.L.mean())
    res_sd = np.array([(tr.L.to_numpy() - predict_outcome(mL, Xtr, 0)[np.arange(len(tr)), atr])[atr == k].std()
                       for k in range(N_ARMS)])
    mE = fit_outcome(Xtr, atr, tr.E.to_numpy(), SEED)
    fE = predict_outcome(mE, Xte, tr.E.mean())
    n = len(te)
    pols = {"Patented hybrid": hyb.loc[te.dec_id, [f"patented_p{k}" for k in range(N_ARMS)]].to_numpy(),
            "Learned lambda=0.0": greedy_policy(fE / fE.std(), mu),
            "Learned lambda=1.0": greedy_policy(fL / fL.std(), mu),
            "Always L-mid": np.eye(N_ARMS)[np.full(n, 4)]}
    truth = {p: float((pi * fL).sum(1).mean()) for p, pi in pols.items()}
    cat = [CONTEXT.index("level"), CONTEXT.index("cluster")]
    makers = {
        "gradient boosting": lambda: HistGradientBoostingClassifier(max_iter=200, max_leaf_nodes=31,
                                                                    categorical_features=cat, random_state=SEED),
        "gradient boosting (regularised)": lambda: HistGradientBoostingClassifier(
            max_iter=150, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=200, l2_regularization=1.0,
            categorical_features=cat, random_state=SEED),
    }
    rng = np.random.default_rng(SEED)
    rows = []
    for rep in range(REPS):
        a = np.array([rng.choice(N_ARMS, p=p) for p in mu])
        r = fL[np.arange(n), a] + rng.normal(0, res_sd[a])
        users = te.user.to_numpy()
        f = te.user.map(dict(zip(te.user.unique(), rng.integers(0, 2, te.user.nunique())))).to_numpy()
        Q = np.zeros((n, N_ARMS))
        for k in range(2):
            Q[f == k] = predict_outcome(fit_outcome(Xte[f != k], a[f != k], r[f != k], SEED), Xte[f == k], r.mean())
        for mname, make in makers.items():
            MU = np.zeros((n, N_ARMS))
            for k in range(2):
                MU[f == k] = probs(make().fit(Xte[f != k], a[f != k]), Xte[f == k])
            # calibration of rare-arm propensities: mean predicted vs true probability
            for p, pi in pols.items():
                c = contributions(pi, a, r, MU, Q)
                idx = np.arange(n)
                resid = r - Q[idx, a]
                w = c["w"]
                dm = c["dm"]
                ests = {"DR-clip10": (dm + np.minimum(w, 10) * resid).mean(),
                        "DR-clip20": (dm + np.minimum(w, 20) * resid).mean(),
                        "SNDR": dm.mean() + (w * resid).sum() / w.sum(),
                        "Switch-DR(20)": (dm + np.where(w <= 20, w, 0) * resid).mean(),
                        "DM": dm.mean()}
                rows.append({"rep": rep, "behaviour_model": mname, "policy": p, "truth": truth[p], **ests,
                             "IPS": c["ips"].mean(), "SNIPS": c["ips"].sum() / c["w"].sum(), "DR": c["dr"].mean(),
                             "mean_mu_hat_lecture": MU[:, 3:].sum(1).mean(), "true_mu_lecture": mu[:, 3:].sum(1).mean()})
        print(f"rep {rep} ({time.time()-t0:.0f}s)")
    df = pd.DataFrame(rows)
    est_cols = ["DM", "IPS", "SNIPS", "DR", "DR-clip10", "DR-clip20", "SNDR", "Switch-DR(20)"]
    long = df.melt(id_vars=["rep", "behaviour_model", "policy", "truth"], value_vars=est_cols,
                   var_name="estimator", value_name="estimate")
    long["err"] = long.estimate - long.truth
    out = long.groupby(["behaviour_model", "estimator", "policy"]).agg(
        truth=("truth", "first"), bias=("err", "mean"), rmse=("err", lambda e: np.sqrt((e ** 2).mean()))).reset_index()
    out.to_csv(TABLES / "semisynth_estimators.csv", index=False)
    print(out.pivot_table(index=["behaviour_model", "estimator"], columns="policy", values="bias").round(4).to_string())
    from scipy.stats import kendalltau
    tau = long.groupby(["behaviour_model", "estimator", "rep"]).apply(
        lambda g: kendalltau(g.truth, g.estimate).statistic, include_groups=False).groupby(level=[0, 1]).mean()
    print(tau.round(3))
    print(out.round(4).to_string())


if __name__ == "__main__":
    main()
