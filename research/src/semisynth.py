"""Semi-synthetic check that the OPE estimators recover known policy values.

Real EdNet test contexts; ground-truth reward functions f_E, f_L and behaviour policy mu are
models fitted on *train* users; logged actions and rewards are simulated from them. Estimators
are then run exactly as in the main study (nuisances re-fitted on the simulated log).

Output: TABLES/semisynth.csv (bias, RMSE, CI coverage per estimator x policy x reward)
"""
import time

import numpy as np
import pandas as pd

from config import SUFFIX, PROCESSED, SEED, TABLES
from ope import (N_ARMS, X_of, contributions, crossfit_nuisance, fit_behavior, fit_outcome, greedy_policy,
                 predict_behavior, predict_outcome, prepare, summarize)

N_CTX = 120_000
REPS = 5


def main() -> None:
    t0 = time.time()
    dec = prepare(pd.read_parquet(PROCESSED / "decisions.parquet"))
    hyb = pd.read_parquet(PROCESSED / "hybrid_policies.parquet").set_index("dec_id")
    tr = dec[dec.fold == "train"].reset_index(drop=True)
    te = dec[(dec.fold == "test") & dec.dec_id.isin(hyb.index)]
    te = te.sample(n=min(N_CTX, len(te)), random_state=SEED).reset_index(drop=True)
    Xtr, atr = X_of(tr), tr.arm.to_numpy()
    Xte = X_of(te)
    mu = predict_behavior(fit_behavior(Xtr, atr, SEED), Xte)
    truth, noise = {}, {}
    for r in ("E", "L"):
        models = fit_outcome(Xtr, atr, tr[r].to_numpy(), SEED)
        truth[r] = predict_outcome(models, Xte, tr[r].mean())
        fit_tr = predict_outcome(models, Xtr, tr[r].mean())[np.arange(len(tr)), atr]
        noise[r] = np.array([(tr[r].to_numpy() - fit_tr)[atr == k].std() for k in range(N_ARMS)])
    print(f"truth models ready ({time.time()-t0:.0f}s)")

    sE, sL = truth["E"].std(), truth["L"].std()
    n = len(te)
    pols = {
        "Patented hybrid": hyb.loc[te.dec_id, [f"patented_p{k}" for k in range(N_ARMS)]].to_numpy(),
        "Uniform random": np.full((n, N_ARMS), 1 / N_ARMS),
        "Learned lambda=0.0": greedy_policy(truth["E"] / sE, mu),
        "Learned lambda=0.5": greedy_policy(0.5 * truth["L"] / sL + 0.5 * truth["E"] / sE, mu),
        "Learned lambda=1.0": greedy_policy(truth["L"] / sL, mu),
        "Always Q-mid": np.eye(N_ARMS)[np.full(n, 1)],
        "Always L-weak": np.eye(N_ARMS)[np.full(n, 3)],
    }
    true_v = {(p, r): float((pi * truth[r]).sum(1).mean()) for p, pi in pols.items() for r in ("E", "L")}

    rng = np.random.default_rng(SEED)
    rows = []
    for rep in range(REPS):
        a = np.array([rng.choice(N_ARMS, p=p) for p in mu])
        sim = te.copy()
        sim["arm"] = a
        rew = {r: truth[r][np.arange(n), a] + rng.normal(0, noise[r][a]) for r in ("E", "L")}
        MU, Q = crossfit_nuisance(sim, rew, n_folds=2, seed=SEED + rep)
        for p, pi in pols.items():
            for r in ("E", "L"):
                est = summarize(contributions(pi, a, rew[r], MU, Q[r]), sim.user.to_numpy(), n_boot=100,
                                seed=rep)
                for k in ("DM", "IPS", "SNIPS", "DR", "DR_unclipped"):
                    rows.append({"rep": rep, "policy": p, "reward": r, "estimator": k, "estimate": est[k],
                                 "truth": true_v[(p, r)],
                                 "covered": (est.get(f"{k}_lo", np.nan) <= true_v[(p, r)] <= est.get(f"{k}_hi", np.nan))})
        print(f"rep {rep} done ({time.time()-t0:.0f}s)")
    df = pd.DataFrame(rows)
    df["err"] = df.estimate - df.truth
    out = df.groupby(["reward", "policy", "estimator"]).agg(
        truth=("truth", "first"), bias=("err", "mean"), rmse=("err", lambda e: np.sqrt((e ** 2).mean())),
        coverage=("covered", "mean")).reset_index()
    # Ranking agreement: does each estimator order the policies like the truth does?
    from scipy.stats import kendalltau
    taus = []
    for (rep, r, k), g in df.groupby(["rep", "reward", "estimator"]):
        taus.append({"rep": rep, "reward": r, "estimator": k,
                     "kendall_tau": kendalltau(g.truth, g.estimate).statistic})
    tau = pd.DataFrame(taus).groupby(["reward", "estimator"]).kendall_tau.mean().reset_index()
    out.to_csv(TABLES / f"semisynth{SUFFIX}.csv", index=False)
    tau.to_csv(TABLES / f"semisynth_rank_agreement{SUFFIX}.csv", index=False)
    print(out.round(4).to_string())
    print(tau.round(3).to_string())


if __name__ == "__main__":
    main()
