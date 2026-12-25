"""Robustness of the headline comparison (patented hybrid vs learned policies) on EdNet.

Checks
  R1 weight clipping in DR (none / 50 / 10)
  R2 support threshold of the learned policy (0.01 / 0.02 / 0.05 / 0.10)
  R3 behaviour model family (gradient boosting vs multinomial logistic regression)
  R4 alternative reward definitions: E_time, E_continue, L_complete-case (only decisions with a follow-up)
Output: TABLES/robustness.csv
"""
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from config import SUFFIX, PROCESSED, SEED, TABLES
from ope import (N_ARMS, PROP_FLOOR, X_of, boot_diff, contributions, crossfit_nuisance, greedy_policy, prepare,
                 summarize)


def main() -> None:
    dec = prepare(pd.read_parquet(PROCESSED / "decisions.parquet"))
    c = np.load(PROCESSED / f"ope_cache{SUFFIX}.npz")
    te = dec.set_index("dec_id").loc[c["dec_id"]].reset_index()
    hyb = pd.read_parquet(PROCESSED / "hybrid_policies.parquet").set_index("dec_id").loc[te.dec_id]
    a, users = te.arm.to_numpy(), te.user.to_numpy()
    MU, QE, QL = c["MU"], c["QE"], c["QL"]
    MU_pol, TE, TL, tE, tL = c["MU_pol"], c["TE_pol"], c["TL_pol"], float(c["tE"]), float(c["tL"])
    pat = hyb[[f"patented_p{k}" for k in range(N_ARMS)]].to_numpy()
    lam1 = greedy_policy(TL / tL, MU_pol)
    lam0 = greedy_policy(TE / tE, MU_pol)
    rows = []

    def add(check, setting, pols, rE, rL, MU_, QE_, QL_, clip=20.0, mask=None):
        m = np.ones(len(a), bool) if mask is None else mask
        out = {}
        for name, pi in pols.items():
            for r, rr, Q in (("E", rE, QE_), ("L", rL, QL_)):
                out[(name, r)] = contributions(pi[m], a[m], rr[m], MU_[m], Q[m], clip=clip)
        for name in pols:
            if name == "Patented hybrid":
                continue
            for r in ("E", "L"):
                d, lo, hi = boot_diff(out[(name, r)], out[("Patented hybrid", r)], users[m], seed=SEED)
                ess = summarize(out[(name, r)], users[m], n_boot=2)["ESS_frac"]
                rows.append({"check": check, "setting": setting, "policy": name, "reward": r,
                             "diff_vs_patented": d, "lo": lo, "hi": hi, "ESS_frac": ess})

    base = {"Patented hybrid": pat, "DR-learner lambda=1.0": lam1, "DR-learner lambda=0.0": lam0}
    rE, rL = te.E.to_numpy(), te.L.to_numpy()
    for clip in (None, 50.0, 20.0, 10.0):
        add("R1 weight clipping", "none" if clip is None else str(clip), base, rE, rL, MU, QE, QL, clip=clip)
    for eps in (0.01, 0.02, 0.05, 0.10):
        pols = {"Patented hybrid": pat, "DR-learner lambda=1.0": greedy_policy(TL / tL, MU_pol, eps),
                "DR-learner lambda=0.0": greedy_policy(TE / tE, MU_pol, eps)}
        add("R2 support threshold", str(eps), pols, rE, rL, MU, QE, QL)
    # R3: logistic-regression behaviour model, cross-fitted by user
    X = X_of(te)
    ufold = te.user.map(dict(zip(te.user.unique(), np.random.default_rng(SEED).integers(0, 2, te.user.nunique()))))
    MU_lr = np.zeros_like(MU)
    for k in range(2):
        trn, tst = (ufold != k).to_numpy(), (ufold == k).to_numpy()
        lr = make_pipeline(StandardScaler(), LogisticRegression(max_iter=300, C=1.0)).fit(X[trn], a[trn])
        P = np.zeros((tst.sum(), N_ARMS)); P[:, lr.classes_] = lr.predict_proba(X[tst])
        P = np.clip(P, PROP_FLOOR, None); MU_lr[tst] = P / P.sum(1, keepdims=True)
    add("R3 behaviour model", "logistic regression", base, rE, rL, MU_lr, QE, QL)
    # R4: alternative rewards (re-fit outcome models for them)
    alt = {"E_time": (te.duration_s.clip(upper=600) / 600).to_numpy(),
           "E_continue": (te.n_after_sess > 0).astype(float).to_numpy()}
    _, Qalt = crossfit_nuisance(te, alt, n_folds=2, seed=SEED)
    add("R4 reward definition", "E = time on activity only", base, alt["E_time"], rL, MU, Qalt["E_time"], QL)
    add("R4 reward definition", "E = session continues", base, alt["E_continue"], rL, MU, Qalt["E_continue"], QL)
    has = te.has_future.to_numpy() == 1
    add("R4 reward definition", "L complete-case (has follow-up)", base, rE, rL, MU, QE, QL, mask=has)

    out = pd.DataFrame(rows)
    out.to_csv(TABLES / f"robustness{SUFFIX}.csv", index=False)
    print(out.round(4).to_string())


if __name__ == "__main__":
    main()
