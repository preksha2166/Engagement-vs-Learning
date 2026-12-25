"""Secondary study on OULAD: weekly study-mode decisions, real assessment scores as the
learning outcome, and a fairness/heterogeneity audit over demographics.

Decision  : (student, presentation, week w) with study activity in w and an assessment due in w+1..w+3
Arm       : dominant activity group in week w (content / quiz / forum), homepage clicks excluded
E reward  : log(1 + clicks in week w+1)          (engagement, what click-optimised recommenders chase)
L reward  : next assessment score/100 (0 if not submitted) minus the student's prior mean score
Outputs   : TABLES/oulad_*.csv, FIGURES/oulad_frontier.png
"""
import json
import time

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor

from config import FIGURES, OULAD_DIR, SEED, TABLES
from ope import boot_diff, contributions, dr_pseudo_outcomes, fit_pseudo, greedy_policy, summarize

GROUPS = {"content": ["oucontent", "resource", "url", "page", "subpage", "glossary", "dataplus", "htmlactivity",
                      "dualpane", "folder", "repeatactivity", "ouelluminate"],
          "quiz": ["quiz", "externalquiz", "questionnaire"],
          "forum": ["forumng", "oucollaborate", "ouwiki", "sharedsubpage"]}
ARMS = ["content", "quiz", "forum"]
K = len(ARMS)
LAMBDAS = np.round(np.linspace(0, 1, 11), 2)


def load():
    t0 = time.time()
    vle = pd.read_csv(OULAD_DIR / "vle.csv", na_values="?", usecols=["id_site", "activity_type"])
    g = {t: grp for grp, ts in GROUPS.items() for t in ts}
    vle["grp"] = vle.activity_type.map(g)
    sv = pd.read_csv(OULAD_DIR / "studentVle.csv", na_values="?", dtype={"code_module": "category", "code_presentation": "category"})
    sv = sv.merge(vle[["id_site", "grp"]], on="id_site", how="left")
    sv["week"] = sv.date // 7
    sv = sv[sv.week >= 0]
    print(f"studentVle {len(sv):,} rows ({time.time()-t0:.0f}s)")
    key = ["code_module", "code_presentation", "id_student"]
    wk = sv.groupby(key + ["week"], observed=True).sum_click.sum().rename("clicks").reset_index()
    wg = (sv.dropna(subset=["grp"]).groupby(key + ["week", "grp"], observed=True).sum_click.sum()
          .unstack("grp", fill_value=0).reset_index())
    for a in ARMS:
        if a not in wg:
            wg[a] = 0
    w = wk.merge(wg, on=key + ["week"], how="left").fillna({a: 0 for a in ARMS})
    return w, key


def main() -> None:
    t0 = time.time()
    w, key = load()
    w[key[:2]] = w[key[:2]].astype(str)
    info = pd.read_csv(OULAD_DIR / "studentInfo.csv", na_values="?")
    ass = pd.read_csv(OULAD_DIR / "assessments.csv", na_values="?")
    sa = pd.read_csv(OULAD_DIR / "studentAssessment.csv", na_values="?")
    ass = ass[ass.assessment_type != "Exam"].dropna(subset=["date"])
    ass["due_week"] = (ass.date // 7).astype(int)

    # full student-week grid within each presentation so "next week" clicks can be 0
    w = w.sort_values(key + ["week"])
    w["next_clicks"] = w.groupby(key).clicks.shift(-1)
    w["next_week"] = w.groupby(key).week.shift(-1)
    w.loc[w.next_week != w.week + 1, "next_clicks"] = 0  # no activity next week
    w["next_clicks"] = w.next_clicks.fillna(0)
    g = w.groupby(key)
    w["cum_clicks"] = g.clicks.cumsum() - w.clicks
    w["prev_clicks"] = g.clicks.shift(1).fillna(0)
    for a in ARMS:
        w[f"cum_{a}"] = g[a].cumsum() - w[a]
    tot = w[[f"cum_{a}" for a in ARMS]].sum(1) + 3
    for a in ARMS:
        w[f"share_{a}"] = (w[f"cum_{a}"] + 1) / tot
    act = w[ARMS].sum(1)
    w = w[act > 0].copy()
    w["arm"] = w[ARMS].to_numpy().argmax(1)

    # next assessment due in (w, w+3]; score (0 if not submitted); prior mean score
    sc = sa.merge(ass[["id_assessment", "code_module", "code_presentation", "due_week"]], on="id_assessment")
    sc = sc[["code_module", "code_presentation", "id_student", "id_assessment", "due_week", "score"]]
    sc["score"] = sc.score.fillna(0) / 100
    rows = []
    ass_by_pres = {k: g.sort_values("due_week") for k, g in ass.groupby(["code_module", "code_presentation"])}
    w = w.merge(info[key + ["gender", "age_band", "imd_band", "highest_education", "disability",
                            "num_of_prev_attempts", "studied_credits", "final_result"]], on=key, how="left")
    sc_idx = sc.set_index(["code_module", "code_presentation", "id_student", "id_assessment"]).score
    sc_sorted = sc.sort_values("due_week")
    nxt_ass, nxt_due = [], []
    for (m, p), gw in w.groupby(["code_module", "code_presentation"], sort=False):
        A = ass_by_pres.get((m, p))
        if A is None:
            nxt_ass.append(pd.Series(np.nan, index=gw.index)); nxt_due.append(pd.Series(np.nan, index=gw.index))
            continue
        dues = A.due_week.to_numpy()
        j = np.searchsorted(dues, gw.week.to_numpy(), side="right")
        valid = (j < len(dues))
        jj = np.minimum(j, len(dues) - 1)
        within = valid & (dues[jj] <= gw.week.to_numpy() + 3)
        nxt_ass.append(pd.Series(np.where(within, A.id_assessment.to_numpy()[jj], np.nan), index=gw.index))
        nxt_due.append(pd.Series(np.where(within, dues[jj], np.nan), index=gw.index))
    w["next_ass"] = pd.concat(nxt_ass)
    w["next_due"] = pd.concat(nxt_due)
    w = w.dropna(subset=["next_ass"]).copy()
    w["next_ass"] = w.next_ass.astype(int)
    k4 = list(zip(w.code_module, w.code_presentation, w.id_student, w.next_ass))
    w["next_score"] = pd.Series(k4, index=w.index).map(sc_idx.to_dict()).fillna(0.0)
    # prior mean score: assessments due before week w
    sc_sorted["cum"] = sc_sorted.groupby(key).score.cumsum()
    sc_sorted["n"] = sc_sorted.groupby(key).cumcount() + 1
    w = w.sort_values("week")
    pr = pd.merge_asof(w[key + ["week"]].reset_index(), sc_sorted[key + ["due_week", "cum", "n"]]
                       .rename(columns={"due_week": "week"}).sort_values("week"),
                       on="week", by=key, direction="backward", allow_exact_matches=True).set_index("index")
    w["prev_n"] = pr.n.reindex(w.index).fillna(0)
    w["prev_mean"] = (pr.cum / pr.n).reindex(w.index)
    pres_mean = w.groupby(["code_module", "code_presentation"]).next_score.transform("mean")
    w["prev_mean"] = w.prev_mean.fillna(pres_mean)
    w["E"] = np.log1p(w.next_clicks)
    w["L"] = w.next_score - w.prev_mean

    # encode context
    age = {"0-35": 0, "35-55": 1, "55<=": 2}
    edu = {"No Formal quals": 0, "Lower Than A Level": 1, "A Level or Equivalent": 2, "HE Qualification": 3,
           "Post Graduate Qualification": 4}
    w["imd"] = w.imd_band.str.extract(r"(\d+)")[0].astype(float).fillna(-10) / 100  # lower bound of decile, 0-0.9
    w["age"] = w.age_band.map(age).fillna(0)
    w["edu"] = w.highest_education.map(edu).fillna(1)
    w["female"] = (w.gender == "F").astype(int)
    w["disab"] = (w.disability == "Y").astype(int)
    w["module"] = w.code_module.astype("category").cat.codes
    ctx = ["week", "module", "female", "age", "imd", "edu", "disab", "num_of_prev_attempts", "studied_credits",
           "prev_n", "prev_mean"]
    w["log_cum"] = np.log1p(w.cum_clicks); w["log_prev"] = np.log1p(w.prev_clicks)
    ctx += ["log_cum", "log_prev", "share_content", "share_quiz", "share_forum"]
    rng = np.random.default_rng(SEED)
    stu = w.id_student.unique()
    test_set = set(stu[rng.random(len(stu)) < 0.4])
    w["fold"] = np.where(w.id_student.isin(test_set), "test", "train")
    w = w.reset_index(drop=True)
    print(f"OULAD decisions {len(w):,}; arms {np.bincount(w.arm, minlength=K) / len(w)}; "
          f"corr(E,L)={np.corrcoef(w.E, w.L)[0,1]:.3f} ({time.time()-t0:.0f}s)")

    cat_idx = [ctx.index("module")]

    def fit_mu(X, a):
        return HistGradientBoostingClassifier(max_iter=200, categorical_features=cat_idx, random_state=SEED).fit(X, a)

    def pred_mu(m, X):
        P = np.zeros((len(X), K)); P[:, m.classes_] = m.predict_proba(X)
        P = np.clip(P, 0.005, None); return P / P.sum(1, keepdims=True)

    def fit_q(X, a, r):
        return [HistGradientBoostingRegressor(max_iter=200, learning_rate=0.08, min_samples_leaf=40,
                                              categorical_features=cat_idx, random_state=SEED).fit(X[a == k], r[a == k])
                for k in range(K)]

    def pred_q(ms, X):
        return np.column_stack([m.predict(X) for m in ms])

    tr, te = w[w.fold == "train"], w[w.fold == "test"].reset_index(drop=True)
    Xtr, Xte = tr[ctx].to_numpy(float), te[ctx].to_numpy(float)
    atr, ate = tr.arm.to_numpy(), te.arm.to_numpy()
    MU_pol = pred_mu(fit_mu(Xtr, atr), Xte)
    qE, qL = fit_q(Xtr, atr, tr.E.to_numpy()), fit_q(Xtr, atr, tr.L.to_numpy())
    QE_pol, QL_pol = pred_q(qE, Xte), pred_q(qL, Xte)
    sE, sL = pred_q(qE, Xtr).std(), pred_q(qL, Xtr).std()
    # DR-learner on train students (cross-fitted pseudo-outcomes)
    ftr = tr.id_student.map({s: i % 2 for i, s in enumerate(rng.permutation(tr.id_student.unique()))}).to_numpy()
    MUt = np.zeros((len(tr), K)); QEt = np.zeros((len(tr), K)); QLt = np.zeros((len(tr), K))
    for k in range(2):
        a_, b_ = ftr != k, ftr == k
        MUt[b_] = pred_mu(fit_mu(Xtr[a_], atr[a_]), Xtr[b_])
        QEt[b_] = pred_q(fit_q(Xtr[a_], atr[a_], tr.E.to_numpy()[a_]), Xtr[b_])
        QLt[b_] = pred_q(fit_q(Xtr[a_], atr[a_], tr.L.to_numpy()[a_]), Xtr[b_])
    pE = fit_pseudo(Xtr, dr_pseudo_outcomes(MUt, QEt, atr, tr.E.to_numpy()), SEED, cat_idx)
    pL = fit_pseudo(Xtr, dr_pseudo_outcomes(MUt, QLt, atr, tr.L.to_numpy()), SEED, cat_idx)
    TE_pol, TL_pol = pred_q(pE, Xte), pred_q(pL, Xte)
    tE, tL = pred_q(pE, Xtr).std(), pred_q(pL, Xtr).std()
    # cross-fitted evaluation nuisances within test students
    f = te.id_student.map({s: i % 2 for i, s in enumerate(rng.permutation(te.id_student.unique()))}).to_numpy()
    MU = np.zeros((len(te), K)); QE = np.zeros((len(te), K)); QL = np.zeros((len(te), K))
    for k in range(2):
        a_, b_ = f != k, f == k
        MU[b_] = pred_mu(fit_mu(Xte[a_], ate[a_]), Xte[b_])
        QE[b_] = pred_q(fit_q(Xte[a_], ate[a_], te.E.to_numpy()[a_]), Xte[b_])
        QL[b_] = pred_q(fit_q(Xte[a_], ate[a_], te.L.to_numpy()[a_]), Xte[b_])
    users = te.id_student.to_numpy()
    n = len(te)
    pols = {"Uniform random": np.full((n, K), 1 / K)}
    for k, a in enumerate(ARMS):
        pols[f"Always {a}"] = np.eye(K)[np.full(n, k)]
    for lam in LAMBDAS:
        pols[f"Learned lambda={lam:.1f}"] = greedy_policy(lam * QL_pol / sL + (1 - lam) * QE_pol / sE, MU_pol)
    for lam in LAMBDAS:
        pols[f"DR-learner lambda={lam:.1f}"] = greedy_policy(lam * TL_pol / tL + (1 - lam) * TE_pol / tE, MU_pol)
    res, contrib = [], {}
    res.append({"policy": "Logged (behaviour)", "E_DR": te.E.mean(), "L_DR": te.L.mean()})
    contrib[("Logged (behaviour)", "E")] = {"dr": te.E.to_numpy()}
    contrib[("Logged (behaviour)", "L")] = {"dr": te.L.to_numpy()}
    for name, pi in pols.items():
        row = {"policy": name}
        for r, Q in (("E", QE), ("L", QL)):
            c = contributions(pi, ate, te[r].to_numpy(), MU, Q)
            contrib[(name, r)] = c
            est = summarize(c, users, n_boot=200, seed=SEED)
            row.update({f"{r}_{k}": est[k] for k in ("DR", "DR_lo", "DR_hi", "IPS", "SNIPS", "ESS_frac")})
        row.update({f"share_{a}": float(pi[:, k].mean()) for k, a in enumerate(ARMS)})
        res.append(row)
    res = pd.DataFrame(res)
    res.to_csv(TABLES / "oulad_ope.csv", index=False)
    print(res[["policy", "E_DR", "L_DR", "L_DR_lo", "L_DR_hi", "L_ESS_frac", "share_content", "share_quiz",
               "share_forum"]].round(4).to_string())

    # fairness / heterogeneity: learning-optimised (lambda=1) vs engagement-optimised (lambda=0)
    te["imd_grp"] = pd.cut(te.imd, [-0.05, 0.25, 0.55, 1.0], labels=["most deprived (0-30%)", "middle (30-60%)",
                                                                     "least deprived (60-100%)"])
    te.loc[te.imd < 0, "imd_grp"] = np.nan
    het = []
    pick = lambda pre: max([f"Learned lambda={pre}", f"DR-learner lambda={pre}"],
                           key=lambda p: res.set_index("policy").loc[p, "L_DR"] if pre == "1.0" else
                           res.set_index("policy").loc[p, "E_DR"])
    L1, L0 = pick("1.0"), pick("0.0")
    print(f"fairness compares {L1} vs {L0}")
    te["all"] = "all students"
    for col in ["all", "imd_grp", "disability", "gender", "age_band", "highest_education"]:
        for gv, idx in te.groupby(col, observed=True).groups.items():
            idx = np.asarray(idx)
            for r in ("L", "E"):
                m, lo, hi = boot_diff({"dr": contrib[(L1, r)]["dr"][idx]}, {"dr": contrib[(L0, r)]["dr"][idx]},
                                      users[idx], seed=SEED)
                v1 = contrib[(L1, r)]["dr"][idx].mean()
                het.append({"attribute": col, "group": str(gv), "n": len(idx), "reward": r,
                            "value_lambda1": v1, "diff_l1_minus_l0": m, "lo": lo, "hi": hi})
    pd.DataFrame(het).to_csv(TABLES / "oulad_fairness.csv", index=False)

    # validity check: does the L reward track final outcomes?
    val = te.groupby("final_result").L.mean().to_dict()
    json.dump({"n_decisions": len(w), "n_test": n, "corr_E_L": float(np.corrcoef(w.E, w.L)[0, 1]),
               "mean_L_by_final_result": val, "arm_share": dict(zip(ARMS, np.bincount(w.arm, minlength=K) / len(w)))},
              open(TABLES / "oulad_meta.json", "w"), indent=2, default=float)

    fig, ax = plt.subplots(figsize=(6.6, 4.8))
    lam = res[res.policy.str.startswith("Learned")]
    ax.plot(lam.E_DR, lam.L_DR, "-o", color="#2a6fdb", label="Direct-method learner (λ sweep)")
    lam2 = res[res.policy.str.startswith("DR-learner")]
    ax.plot(lam2.E_DR, lam2.L_DR, "-s", color="#17becf", label="DR-learner (λ sweep)")
    for _, r in res[~res.policy.str.contains("lambda")].iterrows():
        ax.scatter(r.E_DR, r.L_DR, s=60, edgecolors="k", label=r.policy, zorder=3)
    ax.set_xlabel("Engagement value: log(1+clicks next week) (DR)")
    ax.set_ylabel("Learning value: next score − prior mean (DR)")
    ax.set_title("OULAD: engagement–learning frontier (test students)")
    ax.grid(alpha=0.3); ax.legend(fontsize=7)
    fig.tight_layout(); fig.savefig(FIGURES / "oulad_frontier.png", dpi=180)
    print(f"done ({time.time()-t0:.0f}s)")


if __name__ == "__main__":
    main()
