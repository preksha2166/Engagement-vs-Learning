"""Practice-only analysis: all policies restricted to the three question-difficulty arms.

Lectures are only 3.5% of logged decisions, so policies that recommend them are evaluated with very
small effective sample sizes. Restricting to {Q-hard, Q-mid, Q-easy} isolates the *difficulty*
decision, which is well supported in the logs, and gives the cleanest test of H1/H2/H4.

Outputs: TABLES/ope_qonly.csv, TABLES/ope_qonly_diff.csv, TABLES/heterogeneity_qonly.csv,
         FIGURES/frontier_qonly.png
"""
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from config import SUFFIX, FIGURES, PROCESSED, SEED, TABLES
from ope import N_ARMS, SUPPORT_EPS, boot_diff, contributions, prepare, summarize

QARMS = [0, 1, 2]
LAMBDAS = np.round(np.linspace(0, 1, 11), 2)


def greedy_q(score, MU, eps=SUPPORT_EPS):
    s = np.full_like(score, -np.inf)
    s[:, QARMS] = np.where(MU[:, QARMS] >= eps, score[:, QARMS], -np.inf)
    # if no question arm has support (never in practice), fall back to the most supported question arm
    none = ~np.isfinite(s).any(1)
    s[np.ix_(np.flatnonzero(none), QARMS)] = MU[none][:, QARMS]
    pi = np.zeros_like(score)
    pi[np.arange(len(s)), s.argmax(1)] = 1.0
    return pi


def main() -> None:
    dec = prepare(pd.read_parquet(PROCESSED / "decisions.parquet"))
    c = np.load(PROCESSED / f"ope_cache{SUFFIX}.npz")
    te = dec.set_index("dec_id").loc[c["dec_id"]].reset_index()
    hyb = pd.read_parquet(PROCESSED / "hybrid_policies.parquet").set_index("dec_id").loc[te.dec_id]
    a, users = te.arm.to_numpy(), te.user.to_numpy()
    MU, QE, QL, MU_pol = c["MU"], c["QE"], c["QL"], c["MU_pol"]
    n = len(te)

    def renorm_q(P):
        P = P.copy(); P[:, 3:] = 0
        s = P.sum(1, keepdims=True)
        P[s[:, 0] == 0, 1] = 1.0  # recommender put all mass on lectures -> default to Q-mid
        return P / P.sum(1, keepdims=True)

    pols = {"Uniform over questions": renorm_q(np.ones((n, N_ARMS)))}
    for k, nm in zip(QARMS, ["Q-hard", "Q-mid", "Q-easy"]):
        pols[f"Always {nm}"] = np.eye(N_ARMS)[np.full(n, k)]
    for key, label in (("pop", "Popularity"), ("hybrid_fixed", "Hybrid (fixed weights)"),
                       ("patented", "Patented hybrid")):
        pols[label] = renorm_q(hyb[[f"{key}_p{k}" for k in range(N_ARMS)]].to_numpy())
    for lam in LAMBDAS:
        pols[f"DM-learner lambda={lam:.1f}"] = greedy_q(lam * c["QL_pol"] / float(c["sL"]) +
                                                       (1 - lam) * c["QE_pol"] / float(c["sE"]), MU_pol)
        pols[f"DR-learner lambda={lam:.1f}"] = greedy_q(lam * c["TL_pol"] / float(c["tL"]) +
                                                       (1 - lam) * c["TE_pol"] / float(c["tE"]), MU_pol)
    rows, contrib = [], {}
    qmask = np.isin(a, QARMS)
    rows.append({"policy": "Logged (questions only)", "E_DR": te.E[qmask].mean(), "L_DR": te.L[qmask].mean()})
    for name, pi in pols.items():
        row = {"policy": name}
        for r, Q in (("E", QE), ("L", QL)):
            cc = contributions(pi, a, te[r].to_numpy(), MU, Q)
            contrib[(name, r)] = cc
            est = summarize(cc, users, n_boot=300, seed=SEED)
            row.update({f"{r}_{k}": est[k] for k in ("DM", "IPS", "SNIPS", "DR", "DR_lo", "DR_hi", "ESS_frac")})
        row.update({f"share_{nm}": float(pi[:, k].mean()) for k, nm in zip(QARMS, ["Q-hard", "Q-mid", "Q-easy"])})
        mastery = np.array([0.45, 0.65, 0.85])  # band midpoints of predicted success
        row["mean_target_success"] = float((pi[:, QARMS] * mastery).sum(1).mean())
        rows.append(row)
    res = pd.DataFrame(rows)
    res.to_csv(TABLES / f"ope_qonly{SUFFIX}.csv", index=False)
    print(res[["policy", "E_DR", "E_DR_lo", "E_DR_hi", "L_DR", "L_DR_lo", "L_DR_hi", "L_IPS", "L_SNIPS",
               "L_ESS_frac", "share_Q-hard", "share_Q-easy"]].round(4).to_string())

    diffs = []
    for name in pols:
        if name == "Patented hybrid":
            continue
        for r in ("E", "L"):
            d, lo, hi = boot_diff(contrib[(name, r)], contrib[("Patented hybrid", r)], users, seed=SEED)
            diffs.append({"policy": name, "reward": r, "diff_vs_patented": d, "lo": lo, "hi": hi})
    pd.DataFrame(diffs).to_csv(TABLES / f"ope_qonly_diff{SUFFIX}.csv", index=False)
    print(pd.DataFrame(diffs).query("policy.str.contains('DR-learner lambda=(0.0|0.5|1.0)')", engine="python")
          .round(4).to_string())

    best = "DR-learner lambda=1.0"
    te["mastery_tercile"] = pd.qcut(te.acc_cum, 3, labels=["low", "mid", "high"])
    het = []
    for col in ["level", "mastery_tercile"]:
        for g, idx in te.groupby(col, observed=True).groups.items():
            idx = np.asarray(idx)
            for r in ("L", "E"):
                d, lo, hi = boot_diff({"dr": contrib[(best, r)]["dr"][idx]},
                                      {"dr": contrib[("Patented hybrid", r)]["dr"][idx]}, users[idx], seed=SEED)
                het.append({"group": col, "value": str(g), "n": len(idx), "reward": r, "diff": d, "lo": lo, "hi": hi})
    pd.DataFrame(het).to_csv(TABLES / f"heterogeneity_qonly{SUFFIX}.csv", index=False)
    print(pd.DataFrame(het).round(4).to_string())

    fig, ax = plt.subplots(figsize=(7, 5))
    for pre, col, mk in (("DM-learner", "#2a6fdb", "o"), ("DR-learner", "#17becf", "s")):
        l = res[res.policy.str.startswith(pre)]
        ax.plot(l.E_DR, l.L_DR, f"-{mk}", color=col, label=f"{pre} (λ: 0→1)")
        for _, r in l.iterrows():
            if r.policy.endswith(("=0.0", "=1.0")):
                ax.annotate("λ=" + r.policy[-3:], (r.E_DR, r.L_DR), textcoords="offset points", xytext=(4, 4),
                            fontsize=7, color=col)
    for name, colr, mk in (("Patented hybrid", "#d62728", "*"), ("Hybrid (fixed weights)", "#ff7f0e", "P"),
                           ("Popularity", "#7f7f7f", "s"), ("Always Q-hard", "#08306b", "v"),
                           ("Always Q-mid", "#2171b5", "v"), ("Always Q-easy", "#6baed6", "v"),
                           ("Logged (questions only)", "#2ca02c", "D")):
        r = res[res.policy == name].iloc[0]
        if "E_DR_lo" in r and pd.notna(r.get("E_DR_lo")):
            ax.errorbar(r.E_DR, r.L_DR, xerr=[[r.E_DR - r.E_DR_lo], [r.E_DR_hi - r.E_DR]],
                        yerr=[[r.L_DR - r.L_DR_lo], [r.L_DR_hi - r.L_DR]], fmt="none", ecolor=colr, alpha=0.4)
        ax.scatter(r.E_DR, r.L_DR, c=colr, marker=mk, s=160 if mk == "*" else 60, edgecolors="k", linewidths=0.4,
                   label=name, zorder=5)
    ax.set_xlabel("Engagement value (DR)")
    ax.set_ylabel("Learning value (DR)")
    ax.set_title("Practice-only policies (difficulty decision) — EdNet test users")
    ax.grid(alpha=0.3)
    ax.legend(fontsize=7)
    fig.tight_layout()
    fig.savefig(FIGURES / f"frontier_qonly{SUFFIX}.png", dpi=180)


if __name__ == "__main__":
    main()
