"""Export a compact sample of real EdNet test decisions for the interactive demo page.

For each sampled decision: learner profile, the patented hybrid's arm distribution, the learned
policies' arm choice for every lambda (immediate- and durable-learning runs), per-arm model
estimates (cross-fitted, test-fold) of engagement / immediate / durable learning, and what the
learner actually did. Also the policy-level DR values for the frontier chart.

Output: research/demo/data.js (window.DEMO = {...})
"""
import json

import numpy as np
import pandas as pd

from config import PROCESSED, RESEARCH_ROOT, SEED, TABLES
from ope import N_ARMS, greedy_policy, prepare

N_PER_LEVEL = 80
LAMS = np.round(np.linspace(0, 1, 11), 2)


def r(x, d=4):
    return [round(float(v), d) for v in np.ravel(x)]


def main() -> None:
    dec = prepare(pd.read_parquet(PROCESSED / "decisions.parquet")).set_index("dec_id", drop=False)
    c = np.load(PROCESSED / "ope_cache.npz")
    c24 = np.load(PROCESSED / "ope_cache_L24.npz")
    assert (c["dec_id"] == c24["dec_id"]).all()
    te = dec.loc[c["dec_id"]].reset_index(drop=True)
    hyb = pd.read_parquet(PROCESSED / "hybrid_policies.parquet").set_index("dec_id").loc[te.dec_id]

    rng = np.random.default_rng(SEED)
    pick = np.concatenate([rng.choice(np.flatnonzero(te.level.to_numpy() == lv), N_PER_LEVEL, replace=False)
                           for lv in (0, 1, 2)])
    pick = np.sort(pick)

    def lam_choices(cache, i):
        TE, TL, MU = cache["TE_pol"][i], cache["TL_pol"][i], cache["MU_pol"][i]
        tE, tL = float(cache["tE"]), float(cache["tL"])
        return np.stack([greedy_policy(l * TL / tL + (1 - l) * TE / tE, MU).argmax(1) for l in LAMS], 1)

    chL, chL24 = lam_choices(c, pick), lam_choices(c24, pick)
    rows = []
    for j, i in enumerate(pick):
        d = te.iloc[i]
        rows.append({
            "id": int(d.dec_id),
            "n": int(round(np.expm1(d.log_n_prev))), "acc": round(float(d.acc_cum), 3),
            "quiz": round(float(d.recent_score), 3), "level": int(d.level),
            "video": round(float(d.visual_share), 3), "lec": round(float(d.lecture_ratio), 3),
            "pos": int(d.sess_pos) + 1, "gap": round(float(np.expm1(d.log_gap_s) / 60), 1),
            "pat": r(hyb.iloc[i][[f"patented_p{k}" for k in range(N_ARMS)]].to_numpy(), 2),
            "lamL": chL[j].tolist(), "lamD": chL24[j].tolist(),
            # the policies' own out-of-sample estimates (DR-learner models fitted on train learners),
            # so the bars agree with what the learned policy picks
            "E": r(c["TE_pol"][i]), "L": r(c["TL_pol"][i]), "D": r(c24["TL_pol"][i]),
            "sup": [1 if v >= 0.02 else 0 for v in c["MU_pol"][i]],  # 1 = option allowed (logging support >= 2%)
            "did": int(d.arm),
            "obsE": round(float(d.E), 3),
            "obsL": None if not d.has_future else round(float(d.L_resid), 3),
            "obsD": None if not d.has_future24 else round(float(d.L24_resid), 3),
        })

    def pol_table(fname):
        t = pd.read_csv(TABLES / fname).set_index("policy")
        out = {"lam": [[float(l), round(float(t.loc[f"DR-learner lambda={l:.1f}", "E_DR"]), 4),
                        round(float(t.loc[f"DR-learner lambda={l:.1f}", "L_DR"]), 4)] for l in LAMS]}
        for k, name in (("pat", "Patented hybrid"), ("log", "Logged (behaviour)"), ("pop", "Popularity")):
            out[k] = [round(float(t.loc[name, "E_DR"]), 4), round(float(t.loc[name, "L_DR"]), 4)]
        return out

    demo = {"students": rows, "frontier": {"L": pol_table("ope_main.csv"), "D": pol_table("ope_main_L24.csv")},
            "n_test": int(len(te)), "n_users": int(te.user.nunique())}
    out = RESEARCH_ROOT / "demo"
    out.mkdir(exist_ok=True)
    txt = "window.DEMO = " + json.dumps(demo, separators=(",", ":")) + ";\n"
    (out / "data.js").write_text(txt, encoding="utf-8")
    print(f"{len(rows)} students, {len(txt)//1024} KB")
    print(json.dumps(demo["frontier"], indent=1)[:800])


if __name__ == "__main__":
    main()
