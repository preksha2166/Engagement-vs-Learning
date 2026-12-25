"""Main study on EdNet: engagement vs learning value of recommendation policies.

1. Policy learning (train users): reward models q_E, q_L per arm -> greedy policies, lambda sweep.
2. Evaluation (test users): cross-fitted behaviour + outcome models -> DM / IPS / SNIPS / DR with
   user-cluster bootstrap CIs.
3. H1/H2 frontier, H3 heterogeneity, H4 mechanism (action mix), H5 NDCG vs learning.

Outputs in TABLES/ and FIGURES/, plus PROCESSED/ope_cache.npz for later experiments (LLM, semi-synthetic).
"""
import json
import time

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from config import SUFFIX, FIGURES, PROCESSED, SEED, TABLES
from ope import (ARM_NAMES, CONTEXT, SUPPORT_EPS, N_ARMS, X_of, boot_diff, contributions, crossfit_nuisance, dr_pseudo_outcomes,
                 fit_behavior, fit_outcome, fit_pseudo, greedy_policy, predict_behavior, predict_outcome, prepare,
                 summarize)

LAMBDAS = np.round(np.linspace(0, 1, 11), 2)
REC_NAMES = {"pop": "Popularity", "cf": "SVD-CF only", "cb": "TF-IDF-CB only", "pref": "Preference only",
             "clu": "Cluster-pop only", "hybrid_fixed": "Hybrid (fixed weights)", "patented": "Patented hybrid"}


def main() -> None:
    t0 = time.time()
    dec = prepare(pd.read_parquet(PROCESSED / "decisions.parquet"))
    hyb = pd.read_parquet(PROCESSED / "hybrid_policies.parquet")
    tr = dec[dec.fold == "train"].reset_index(drop=True)
    te = dec[(dec.fold == "test") & dec.dec_id.isin(hyb.dec_id)].reset_index(drop=True)
    hyb = hyb.set_index("dec_id").loc[te.dec_id].reset_index()
    print(f"train {len(tr):,} / test {len(te):,} decisions")

    # ---------- 1. policy learning on train users ----------
    Xtr, atr = X_of(tr), tr.arm.to_numpy()
    mu_tr = fit_behavior(Xtr, atr, SEED)
    qE_models = fit_outcome(Xtr, atr, tr.E.to_numpy(), SEED)
    qL_models = fit_outcome(Xtr, atr, tr.L.to_numpy(), SEED)
    Xte = X_of(te)
    MU_pol = predict_behavior(mu_tr, Xte)            # support for the constraint
    QE_pol = predict_outcome(qE_models, Xte, tr.E.mean())
    QL_pol = predict_outcome(qL_models, Xte, tr.L.mean())
    # standardise the two objectives on train predictions so lambda is scale-free
    QE_tr = predict_outcome(qE_models, Xtr, tr.E.mean())
    QL_tr = predict_outcome(qL_models, Xtr, tr.L.mean())
    sE, sL = QE_tr.std(), QL_tr.std()
    print(f"policy models fitted ({time.time()-t0:.0f}s); scale E {sE:.4f}, L {sL:.4f}")
    # DR-learner: regress cross-fitted doubly-robust pseudo-outcomes (train users only)
    MU_trx, Q_trx = crossfit_nuisance(tr, {"E": tr.E.to_numpy(), "L": tr.L.to_numpy()}, n_folds=2, seed=SEED)
    cat = [CONTEXT.index("level"), CONTEXT.index("cluster")]
    GE = dr_pseudo_outcomes(MU_trx, Q_trx["E"], atr, tr.E.to_numpy())
    GL = dr_pseudo_outcomes(MU_trx, Q_trx["L"], atr, tr.L.to_numpy())
    pE_models, pL_models = fit_pseudo(Xtr, GE, SEED, cat), fit_pseudo(Xtr, GL, SEED, cat)
    TE_pol = np.column_stack([m.predict(Xte) for m in pE_models])
    TL_pol = np.column_stack([m.predict(Xte) for m in pL_models])
    tE = np.column_stack([m.predict(Xtr) for m in pE_models]).std()
    tL = np.column_stack([m.predict(Xtr) for m in pL_models]).std()
    print(f"DR-learner fitted ({time.time()-t0:.0f}s)")

    # ---------- 2. evaluation nuisances, cross-fitted on test users ----------
    rE, rL = te.E.to_numpy(), te.L.to_numpy()
    MU, Q = crossfit_nuisance(te, {"E": rE, "L": rL}, n_folds=2, seed=SEED)
    print(f"evaluation nuisances fitted ({time.time()-t0:.0f}s)")
    a, users = te.arm.to_numpy(), te.user.to_numpy()
    n = len(te)

    policies = {}
    logged = np.zeros((n, N_ARMS)); logged[np.arange(n), a] = 1
    policies["Logged (behaviour)"] = None
    policies["Uniform random"] = np.full((n, N_ARMS), 1 / N_ARMS)
    for k in range(N_ARMS):
        p = np.zeros((n, N_ARMS)); p[:, k] = 1
        policies[f"Always {ARM_NAMES[k]}"] = p
    for key, label in REC_NAMES.items():
        cols = [f"{key}_p{k}" for k in range(N_ARMS)]
        if cols[0] in hyb:
            policies[label] = hyb[cols].to_numpy()
    for lam in LAMBDAS:
        policies[f"Learned lambda={lam:.1f}"] = greedy_policy(lam * QL_pol / sL + (1 - lam) * QE_pol / sE, MU_pol)
    for lam in LAMBDAS:
        policies[f"DR-learner lambda={lam:.1f}"] = greedy_policy(lam * TL_pol / tL + (1 - lam) * TE_pol / tE, MU_pol)

    rows, contrib = [], {}
    for name, pi in policies.items():
        row = {"policy": name}
        for rname, r in (("E", rE), ("L", rL)):
            if pi is None:  # on-policy value of the logged data
                mean = r.mean()
                uniq, inv = np.unique(users, return_inverse=True)
                s = np.bincount(inv, weights=r); c = np.bincount(inv).astype(float)
                rng = np.random.default_rng(SEED)
                bs = [(s * w).sum() / (c * w).sum() for w in
                      (np.bincount(rng.integers(0, len(uniq), len(uniq)), minlength=len(uniq)) for _ in range(200))]
                lo, hi = np.percentile(bs, [2.5, 97.5])
                row.update({f"{rname}_{k}": mean for k in ("DM", "IPS", "SNIPS", "DR")})
                row.update({f"{rname}_DR_lo": lo, f"{rname}_DR_hi": hi, f"{rname}_ESS_frac": 1.0})
                contrib[(name, rname)] = {"dr": r.copy(), "w": np.ones(n)}
                continue
            c = contributions(pi, a, r, MU, Q[rname])
            contrib[(name, rname)] = c
            est = summarize(c, users, n_boot=200, seed=SEED)
            row.update({f"{rname}_{k}": v for k, v in est.items()})
        if pi is not None:
            # share of the policy's probability mass on arms the logging policy almost never used
            row["offsupport_mass"] = float((pi * (MU < SUPPORT_EPS)).sum(1).mean())
        rows.append(row)
    res = pd.DataFrame(rows)
    res.to_csv(TABLES / f"ope_main{SUFFIX}.csv", index=False)
    show = res[["policy", "E_DR", "E_DR_lo", "E_DR_hi", "L_DR", "L_DR_lo", "L_DR_hi", "L_IPS", "L_SNIPS",
                "L_ESS_frac"]]
    print(show.round(4).to_string())
    print(f"OPE done ({time.time()-t0:.0f}s)")

    # ---------- paired differences vs the patented hybrid ----------
    ref = "Patented hybrid"
    diffs = []
    for name in policies:
        if name == ref or name == "Logged (behaviour)":
            continue
        for rname in ("E", "L"):
            m, lo, hi = boot_diff(contrib[(name, rname)], contrib[(ref, rname)], users, seed=SEED)
            diffs.append({"policy": name, "reward": rname, "diff_vs_patented": m, "lo": lo, "hi": hi})
    pd.DataFrame(diffs).to_csv(TABLES / f"ope_diff_vs_patented{SUFFIX}.csv", index=False)

    # ---------- H3 heterogeneity: learning gain of best learned policy vs patented, by subgroup ----------
    best = res[res.policy.isin(["Learned lambda=1.0", "DR-learner lambda=1.0"])].sort_values("L_DR").iloc[-1]
    lamL = best.policy
    print(f"heterogeneity uses {lamL}")
    d = contrib[(lamL, "L")]["dr"] - contrib[(ref, "L")]["dr"]
    dE = contrib[(lamL, "E")]["dr"] - contrib[(ref, "E")]["dr"]
    te["mastery_tercile"] = pd.qcut(te.acc_cum, 3, labels=["low", "mid", "high"])
    het = []
    for col in ["level", "mastery_tercile", "cluster"]:
        for gval, idx in te.groupby(col, observed=True).groups.items():
            idx = np.asarray(idx)
            sub = {"dr": d[idx]}
            m, lo, hi = boot_diff({"dr": d[idx]}, {"dr": np.zeros(len(idx))}, users[idx], seed=SEED)
            mE, loE, hiE = boot_diff({"dr": dE[idx]}, {"dr": np.zeros(len(idx))}, users[idx], seed=SEED)
            het.append({"group": col, "value": str(gval), "n": len(idx), "dL": m, "dL_lo": lo, "dL_hi": hi,
                        "dE": mE, "dE_lo": loE, "dE_hi": hiE})
    pd.DataFrame(het).to_csv(TABLES / f"heterogeneity{SUFFIX}.csv", index=False)

    # ---------- H4 mechanism: action mix of each policy ----------
    mix = {name: (pi if pi is not None else logged).mean(0) for name, pi in policies.items()}
    mix = pd.DataFrame(mix, index=ARM_NAMES).T
    mix.to_csv(TABLES / f"action_mix{SUFFIX}.csv")

    # ---------- Figures ----------
    plot_frontier(res)
    plot_mix(mix)
    plot_h5(res)
    np.savez_compressed(PROCESSED / f"ope_cache{SUFFIX}.npz", MU=MU, QE=Q["E"], QL=Q["L"], MU_pol=MU_pol,
                        QE_pol=QE_pol, QL_pol=QL_pol, sE=sE, sL=sL, TE_pol=TE_pol, TL_pol=TL_pol, tE=tE, tL=tL,
                        dec_id=te.dec_id.to_numpy())
    json.dump({"n_train": len(tr), "n_test": n, "n_test_users": int(te.user.nunique()),
               "runtime_s": time.time() - t0}, open(TABLES / f"ope_meta{SUFFIX}.json", "w"), indent=2)
    print(f"all done ({time.time()-t0:.0f}s)")


def plot_frontier(res: pd.DataFrame, extra: pd.DataFrame | None = None, fname=None):
    fname = fname or f"frontier{SUFFIX}.png"
    fig, ax = plt.subplots(figsize=(7.2, 5.2))
    lam = res[res.policy.str.startswith("Learned")]
    ax.plot(lam.E_DR, lam.L_DR, "-o", color="#2a6fdb", lw=2, ms=5, label="Direct-method learner (λ sweep)", zorder=3)
    lam2 = res[res.policy.str.startswith("DR-learner")]
    if len(lam2):
        ax.plot(lam2.E_DR, lam2.L_DR, "-s", color="#17becf", lw=2, ms=5, label="DR-learner (λ sweep)", zorder=3)
        for _, r in lam2.iterrows():
            l = r.policy.split("=")[1]
            if l in ("0.0", "1.0"):
                ax.annotate(f"λ={l}", (r.E_DR, r.L_DR), textcoords="offset points", xytext=(6, 4), fontsize=8,
                            color="#17becf")
    for _, r in lam.iterrows():
        l = r.policy.split("=")[1]
        if l in ("0.0", "0.5", "1.0"):
            ax.annotate(f"λ={l}", (r.E_DR, r.L_DR), textcoords="offset points", xytext=(6, -10), fontsize=8,
                        color="#2a6fdb")
    style = {"Patented hybrid": ("#d62728", "*", 260), "Hybrid (fixed weights)": ("#ff7f0e", "P", 120),
             "Popularity": ("#7f7f7f", "s", 70), "Logged (behaviour)": ("#2ca02c", "D", 80),
             "Uniform random": ("#9467bd", "X", 80)}
    for name, (col, mk, sz) in style.items():
        r = res[res.policy == name]
        if len(r):
            r = r.iloc[0]
            ax.errorbar(r.E_DR, r.L_DR, xerr=[[r.E_DR - r.E_DR_lo], [r.E_DR_hi - r.E_DR]],
                        yerr=[[r.L_DR - r.L_DR_lo], [r.L_DR_hi - r.L_DR]], fmt="none", ecolor=col, alpha=0.5)
            ax.scatter(r.E_DR, r.L_DR, c=col, marker=mk, s=sz, label=name, zorder=4, edgecolors="k", linewidths=0.4)
    if extra is not None:
        for _, r in extra.iterrows():
            ax.scatter(r.E_DR, r.L_DR, marker="^", s=110, label=r.policy, zorder=5, edgecolors="k", linewidths=0.4)
    ax.set_xlabel("Engagement value (DR estimate)")
    ax.set_ylabel("Learning value (DR): " + ("durable, ≥24 h later" if SUFFIX else "next same-concept answer"))
    ax.set_title("Engagement–learning frontier on EdNet (test users)")
    ax.grid(alpha=0.3)
    ax.legend(fontsize=8, loc="best")
    fig.tight_layout()
    fig.savefig(FIGURES / fname, dpi=180)
    plt.close(fig)


def plot_mix(mix: pd.DataFrame):
    keep = ["Logged (behaviour)", "Patented hybrid", "Hybrid (fixed weights)", "Popularity",
            "Learned lambda=0.0", "Learned lambda=0.5", "Learned lambda=1.0",
            "DR-learner lambda=0.0", "DR-learner lambda=0.5", "DR-learner lambda=1.0"]
    m = mix.loc[[k for k in keep if k in mix.index]]
    fig, ax = plt.subplots(figsize=(8, 4))
    left = np.zeros(len(m))
    colors = ["#08306b", "#2171b5", "#6baed6", "#7f2704", "#d94801", "#fdae6b"]
    for k, arm in enumerate(ARM_NAMES):
        ax.barh(m.index, m[arm], left=left, color=colors[k], label=arm)
        left += m[arm].to_numpy()
    ax.set_xlabel("Share of recommendations")
    ax.legend(ncol=6, fontsize=7, loc="upper center", bbox_to_anchor=(0.5, 1.15))
    ax.invert_yaxis()
    fig.tight_layout()
    fig.savefig(FIGURES / f"action_mix{SUFFIX}.png", dpi=180)
    plt.close(fig)


def plot_h5(res: pd.DataFrame):
    rk = pd.read_csv(TABLES / "hybrid_ranking.csv").set_index("recommender")
    pts = []
    for key, label in REC_NAMES.items():
        r = res[res.policy == label]
        if len(r) and key in rk.index:
            pts.append((label, rk.loc[key, "NDCG@10"], r.iloc[0].L_DR, r.iloc[0].L_DR_lo, r.iloc[0].L_DR_hi))
    if not pts:
        return
    fig, ax = plt.subplots(figsize=(6.4, 4.4))
    for label, x, y, lo, hi in pts:
        ax.errorbar(x, y, yerr=[[y - lo], [hi - y]], fmt="o", capsize=3)
        ax.annotate(label, (x, y), textcoords="offset points", xytext=(5, 4), fontsize=8)
    ax.set_xlabel("NDCG@10 (next-activity prediction)")
    ax.set_ylabel("Learning value of induced policy (DR)")
    ax.set_title("Accuracy is not learning (H5)")
    ax.grid(alpha=0.3)
    fig.tight_layout()
    fig.savefig(FIGURES / f"ndcg_vs_learning{SUFFIX}.png", dpi=180)
    plt.close(fig)


if __name__ == "__main__":
    main()
