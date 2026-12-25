"""Collect the headline quantities across replication seeds (new learner sample + split + model seeds).

Output: outputs/tables/seed_summary.csv and a markdown block appended to outputs/results_tables.md
"""
import json

import numpy as np
import pandas as pd

from config import OUTPUTS

SEEDS = {"20261225 (main)": OUTPUTS / "tables"}
for p in sorted((OUTPUTS / "seeds").glob("s*/tables")):
    SEEDS[p.parent.name[1:]] = p


def get(tdir, fname, policy, col, reward=None):
    f = tdir / fname
    if not f.exists():
        return np.nan
    d = pd.read_csv(f)
    d = d[d.policy == policy]
    if reward is not None:
        d = d[d.reward == reward]
    return float(d.iloc[0][col]) if len(d) else np.nan


def main() -> None:
    rows = []
    for seed, t in SEEDS.items():
        kt = json.load(open(t / "kt_metrics.json")) if (t / "kt_metrics.json").exists() else {}
        rk = pd.read_csv(t / "hybrid_ranking.csv").set_index("recommender") if (t / "hybrid_ranking.csv").exists() else None
        row = {"seed": seed, "KT AUC": kt.get("test_auc", np.nan),
               "NDCG patented": rk.loc["patented", "NDCG@10"] if rk is not None else np.nan,
               "NDCG popularity": rk.loc["pop", "NDCG@10"] if rk is not None else np.nan}
        for suf, lab in (("", "L"), ("_L24", "L24")):
            m = f"ope_main{suf}.csv"
            row[f"patented−logged E"] = get(t, m, "Patented hybrid", "E_DR") - get(t, m, "Logged (behaviour)", "E_DR")
            row[f"patented−logged {lab}"] = get(t, m, "Patented hybrid", "L_DR") - get(t, m, "Logged (behaviour)", "L_DR")
            dfn = f"ope_diff_vs_patented{suf}.csv"
            for r in ("E", "L"):
                for stat in ("diff_vs_patented", "lo", "hi"):
                    key = {"diff_vs_patented": "", "lo": " lo", "hi": " hi"}[stat]
                    name = f"λ1−patented {('E (' + lab + '-optimised run)') if r == 'E' else lab}{key}"
                    row[name] = get(t, dfn, "DR-learner lambda=1.0", stat, r)
            q = f"ope_qonly_diff{suf}.csv"
            row[f"practice: easy−patented {lab}"] = get(t, q, "Always Q-easy", "diff_vs_patented", "L")
            row[f"practice: λ1−patented {lab}"] = get(t, q, "DR-learner lambda=1.0", "diff_vs_patented", "L")
        row["practice: easy−patented E"] = get(t, "ope_qonly_diff.csv", "Always Q-easy", "diff_vs_patented", "E")
        rows.append(row)
    df = pd.DataFrame(rows).set_index("seed").T
    df.to_csv(OUTPUTS / "tables" / "seed_summary.csv")
    md = "\n\n## Table 12. Replication across seeds (new learner sample, split and model seeds)\n\n" + \
         df.round(4).to_markdown()
    p = OUTPUTS / "results_tables.md"
    txt = p.read_text(encoding="utf-8")
    if "## Table 12." in txt:
        txt = txt[:txt.index("\n\n## Table 12.")]
    p.write_text(txt + md, encoding="utf-8")
    print(df.round(4).to_string())


if __name__ == "__main__":
    main()
