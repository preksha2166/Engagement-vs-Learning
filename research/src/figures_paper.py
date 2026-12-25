"""Paper figures (static PNG, light surface). Colours: reference palette slots 1-3 (blue, orange, aqua)."""
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from config import FIGURES, TABLES

BLUE, ORANGE, AQUA = "#257de0", "#f47230", "#00b894"
INK, INK2, GRID = "#191919", "#666666", "#e6e6e6"
plt.rcParams.update({"font.size": 9, "axes.edgecolor": INK2, "axes.labelcolor": INK, "xtick.color": INK2,
                     "ytick.color": INK2, "axes.spines.top": False, "axes.spines.right": False,
                     "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.6, "axes.axisbelow": True})


def fig_immediate_vs_durable():
    d = pd.read_csv(TABLES / "ope_diff_vs_patented.csv")
    d24 = pd.read_csv(TABLES / "ope_diff_vs_patented_L24.csv")
    pols = [("DR-learner lambda=1.0", "Learning-optimised (λ=1)"), ("DR-learner lambda=0.0", "Engagement-optimised (λ=0)"),
            ("Always Q-hard", "Always hard practice"), ("Always Q-easy", "Always easy practice"),
            ("Always L-mid", "Always lecture (medium mastery)")]
    fig, ax = plt.subplots(figsize=(6.4, 3.4))
    y = np.arange(len(pols))[::-1]
    for off, df, col, lab in ((0.14, d, BLUE, "Immediate (next same-concept answer)"),
                              (-0.14, d24, ORANGE, "Durable (answer ≥24 h later)")):
        for yi, (p, _) in zip(y, pols):
            r = df[(df.policy == p) & (df.reward == "L")].iloc[0]
            ax.plot([r.lo, r.hi], [yi + off] * 2, color=col, lw=2, solid_capstyle="round")
            ax.plot(r.diff_vs_patented, yi + off, "o", color=col, ms=6, mec="white", mew=1.5,
                    label=lab if yi == y[0] else None)
    ax.axvline(0, color=INK2, lw=0.8)
    ax.set_yticks(y, [n for _, n in pols])
    ax.set_xlabel("Learning value minus patented hybrid (clipped DR, 95% CI)")
    ax.legend(frameon=False, fontsize=8, loc="center right")
    fig.suptitle("Most of the immediate learning gain does not persist a day later", x=0.01, ha="left", fontsize=10,
                 color=INK)
    fig.tight_layout()
    fig.savefig(FIGURES / "fig_immediate_vs_durable.png", dpi=200)
    plt.close(fig)


def fig_practice_tradeoff():
    """Paired differences from the patented hybrid (the comparison the CIs are valid for)."""
    d = pd.read_csv(TABLES / "ope_qonly_diff.csv")
    pts = [("Always Q-easy", "Always easy"), ("Always Q-mid", "Always medium"), ("Always Q-hard", "Always hard"),
           ("DR-learner lambda=0.0", "Learned λ=0 (engagement)"), ("DR-learner lambda=1.0", "Learned λ=1 (learning)")]
    fig, ax = plt.subplots(figsize=(5.8, 4.0))
    ax.axhline(0, color=INK2, lw=0.8)
    ax.axvline(0, color=INK2, lw=0.8)
    for key, lab in pts:
        e = d[(d.policy == key) & (d.reward == "E")].iloc[0]
        l = d[(d.policy == key) & (d.reward == "L")].iloc[0]
        ax.plot([e.lo, e.hi], [l.diff_vs_patented] * 2, color=BLUE, lw=1.4, alpha=0.6)
        ax.plot([e.diff_vs_patented] * 2, [l.lo, l.hi], color=BLUE, lw=1.4, alpha=0.6)
        ax.plot(e.diff_vs_patented, l.diff_vs_patented, "o", color=BLUE, ms=8, mec="white", mew=1.5)
        ax.annotate(lab, (e.diff_vs_patented, l.diff_vs_patented), textcoords="offset points", xytext=(7, 5),
                    fontsize=8, color=INK)
    ax.plot(0, 0, "o", color=ORANGE, ms=9, mec="white", mew=1.5)
    ax.annotate("Patented hybrid", (0, 0), textcoords="offset points", xytext=(-82, -14), fontsize=8, color=INK)
    ax.set_xlabel("Engagement minus patented hybrid (paired 95% CI)")
    ax.set_ylabel("Immediate learning minus patented hybrid")
    fig.suptitle("Practice only: easier questions buy engagement, harder ones buy learning", x=0.01, ha="left",
                 fontsize=10, color=INK)
    fig.tight_layout()
    fig.savefig(FIGURES / "fig_practice_tradeoff.png", dpi=200)
    plt.close(fig)


def fig_who_gains():
    fig, axes = plt.subplots(1, 2, figsize=(7.2, 2.8), sharey=True)
    labels = {"0": "Beginner (<50%)", "1": "Intermediate (50–80%)", "2": "Advanced (>80%)"}
    for ax, suf, col, title in ((axes[0], "", BLUE, "Immediate learning"), (axes[1], "_L24", ORANGE, "Durable learning (≥24 h)")):
        h = pd.read_csv(TABLES / f"heterogeneity{suf}.csv")
        h = h[h.group == "level"].copy()
        h["value"] = h.value.astype(str)
        y = np.arange(len(h))[::-1]
        for yi, (_, r) in zip(y, h.iterrows()):
            ax.plot([r.dL_lo, r.dL_hi], [yi, yi], color=col, lw=2, solid_capstyle="round")
            ax.plot(r.dL, yi, "o", color=col, ms=7, mec="white", mew=1.5)
        ax.axvline(0, color=INK2, lw=0.8)
        ax.set_yticks(y, [labels[v] for v in h.value])
        ax.set_title(title, loc="left", fontsize=9, color=INK)
        ax.set_xlabel("Learning-optimised minus patented")
    fig.suptitle("Gains concentrate among beginners (patent level from recent quiz score)", x=0.01, ha="left",
                 fontsize=10, color=INK)
    fig.tight_layout()
    fig.savefig(FIGURES / "fig_who_gains.png", dpi=200)
    plt.close(fig)


if __name__ == "__main__":
    fig_immediate_vs_durable()
    fig_practice_tradeoff()
    fig_who_gains()
    print("ok")
