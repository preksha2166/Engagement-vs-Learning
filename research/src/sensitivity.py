"""Sensitivity of the patented hybrid's engagement/learning value to the constants the patent leaves open.

Each variant was produced by `hybrid.py` with HYB_* environment variables on 25% of test users.
Output: TABLES/sensitivity.csv
"""
import numpy as np
import pandas as pd

from config import SUFFIX, PROCESSED, SEED, TABLES
from ope import N_ARMS, boot_diff, contributions, greedy_policy, prepare, summarize

VARIANTS = {
    "_eqw": "equal base weights (0.25 each)",
    "_cfheavy": "CF-heavy base weights (0.7/0.1/0.1/0.1)",
    "_hl20": "recency half-life 20 activities",
    "_hl200": "recency half-life 200 activities",
    "_noboost": "no level / style boosts",
}


def main() -> None:
    dec = prepare(pd.read_parquet(PROCESSED / "decisions.parquet"))
    c = np.load(PROCESSED / f"ope_cache{SUFFIX}.npz")
    ids = c["dec_id"]
    te = dec.set_index("dec_id").loc[ids].reset_index()
    base = pd.read_parquet(PROCESSED / "hybrid_policies.parquet").set_index("dec_id")
    cols = [f"patented_p{k}" for k in range(N_ARMS)]
    rows = []
    for tag, label in VARIANTS.items():
        p = PROCESSED / f"hybrid_policies{tag}.parquet"
        if not p.exists():
            print(f"missing {p.name}, skipped")
            continue
        var = pd.read_parquet(p).set_index("dec_id")
        m = np.isin(ids, var.index)
        sub = te[m]
        a, users = sub.arm.to_numpy(), sub.user.to_numpy()
        pols = {"Patented (default)": base.loc[sub.dec_id, cols].to_numpy(),
                f"Patented ({label})": var.loc[sub.dec_id, cols].to_numpy(),
                "DR-learner lambda=1.0": greedy_policy(c["TL_pol"][m] / float(c["tL"]), c["MU_pol"][m]),
                "DR-learner lambda=0.0": greedy_policy(c["TE_pol"][m] / float(c["tE"]), c["MU_pol"][m])}
        contrib = {}
        for name, pi in pols.items():
            for r, Q in (("E", c["QE"][m]), ("L", c["QL"][m])):
                contrib[(name, r)] = contributions(pi, a, sub[r].to_numpy(), c["MU"][m], Q)
        for name in pols:
            for r in ("E", "L"):
                est = summarize(contrib[(name, r)], users, n_boot=200, seed=SEED)
                d, lo, hi = boot_diff(contrib[(name, r)], contrib[("Patented (default)", r)], users, seed=SEED)
                rows.append({"variant": label, "n_decisions": int(m.sum()), "policy": name, "reward": r,
                             "DR": est["DR"], "DR_lo": est["DR_lo"], "DR_hi": est["DR_hi"],
                             "diff_vs_default_patented": d, "lo": lo, "hi": hi})
    out = pd.DataFrame(rows)
    out.to_csv(TABLES / f"sensitivity{SUFFIX}.csv", index=False)
    print(out.round(4).to_string())


if __name__ == "__main__":
    main()
