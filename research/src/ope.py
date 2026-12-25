"""Off-policy evaluation utilities: nuisance models, estimators, cluster bootstrap."""
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor

N_ARMS = 6
ARM_NAMES = ["Q-hard", "Q-mid", "Q-easy", "L-weak", "L-mid", "L-strong"]
CONTEXT = ["log_n_prev", "acc_cum", "lecture_ratio", "visual_share", "log_mean_dur_B", "log_gap_s",
           "log_days_active", "recent_score", "log_sess_pos", "level", "cluster"] + [f"h{i}" for i in range(8)]
PROP_FLOOR = 0.005
SUPPORT_EPS = 0.02
# Headline estimator: DR with importance weights clipped at 20 and a regularised boosting propensity model.
# Chosen on the semi-synthetic benchmark (semisynth_calib.py): unclipped DR overestimates learned policies
# because 1/mu_hat is biased upward where mu is small (Jensen), and those are exactly the arms they choose.
DR_CLIP = 20.0


def prepare(dec: pd.DataFrame) -> pd.DataFrame:
    from config import LREWARD
    dec = dec.copy()
    if LREWARD != "L":
        dec["L"] = dec[LREWARD]
    dec["log_mean_dur_B"] = np.log1p(dec.mean_dur_B)
    dec["log_sess_pos"] = np.log1p(dec.sess_pos)
    return dec


def X_of(dec: pd.DataFrame) -> np.ndarray:
    return dec[CONTEXT].to_numpy(np.float32)


def fit_behavior(X, a, seed=0):
    clf = HistGradientBoostingClassifier(max_iter=150, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=200,
                                         l2_regularization=1.0,
                                         categorical_features=[CONTEXT.index("level"), CONTEXT.index("cluster")],
                                         random_state=seed)
    clf.fit(X, a)
    return clf


def predict_behavior(clf, X):
    P = np.zeros((len(X), N_ARMS))
    P[:, clf.classes_] = clf.predict_proba(X)
    P = np.clip(P, PROP_FLOOR, None)
    return P / P.sum(1, keepdims=True)


def fit_outcome(X, a, r, seed=0):
    """One gradient-boosted regressor per arm; returns list of models (None if arm unseen)."""
    models = []
    for k in range(N_ARMS):
        m = a == k
        if m.sum() < 50:
            models.append(None)
            continue
        reg = HistGradientBoostingRegressor(max_iter=200, learning_rate=0.08, max_leaf_nodes=31,
                                            min_samples_leaf=40, random_state=seed)
        reg.fit(X[m], r[m])
        models.append(reg)
    return models


def predict_outcome(models, X, fallback):
    Q = np.zeros((len(X), N_ARMS))
    for k, m in enumerate(models):
        Q[:, k] = m.predict(X) if m is not None else fallback
    return Q


def crossfit_nuisance(dec: pd.DataFrame, rewards: dict, n_folds=2, seed=0):
    """Cross-fit mu_hat and q_hat within `dec`, splitting by user."""
    X = X_of(dec)
    a = dec.arm.to_numpy()
    users = dec.user.unique()
    rng = np.random.default_rng(seed)
    ufold = dict(zip(users, rng.integers(0, n_folds, len(users))))
    f = dec.user.map(ufold).to_numpy()
    MU = np.zeros((len(dec), N_ARMS))
    Q = {name: np.zeros((len(dec), N_ARMS)) for name in rewards}
    for k in range(n_folds):
        trn, tst = f != k, f == k
        MU[tst] = predict_behavior(fit_behavior(X[trn], a[trn], seed), X[tst])
        for name, r in rewards.items():
            Q[name][tst] = predict_outcome(fit_outcome(X[trn], a[trn], r[trn], seed), X[tst], r[trn].mean())
    return MU, Q


def contributions(pi: np.ndarray, a: np.ndarray, r: np.ndarray, MU: np.ndarray, Q: np.ndarray, clip=DR_CLIP):
    """Per-decision terms for DM / IPS / DR, plus importance weights."""
    n = len(a)
    idx = np.arange(n)
    w = pi[idx, a] / MU[idx, a]
    w_raw = w
    if clip is not None:
        w = np.minimum(w, clip)
    dm = (pi * Q).sum(1)
    ips = w_raw * r                      # IPS / SNIPS reported unclipped (classic definitions)
    dr = dm + w * (r - Q[idx, a])        # headline: clipped DR
    dr_raw = dm + w_raw * (r - Q[idx, a])
    return {"dm": dm, "ips": ips, "dr": dr, "dr_raw": dr_raw, "w": w_raw}


def summarize(c: dict, users: np.ndarray, n_boot=200, seed=0):
    """Point estimates + user-cluster bootstrap CIs for DM, IPS, SNIPS, DR."""
    w, ips, dm, dr = c["w"], c["ips"], c["dm"], c["dr"]
    est = {"DM": dm.mean(), "IPS": ips.mean(), "SNIPS": ips.sum() / w.sum(), "DR": dr.mean(),
           "DR_unclipped": c["dr_raw"].mean() if "dr_raw" in c else np.nan,
           "ESS_frac": (w.sum() ** 2) / (w ** 2).sum() / len(w)}
    # cluster bootstrap over users
    uniq, inv = np.unique(users, return_inverse=True)
    sums = {k: np.bincount(inv, weights=v, minlength=len(uniq)) for k, v in
            {"dm": dm, "ips": ips, "dr": dr, "w": w}.items()}
    cnt = np.bincount(inv, minlength=len(uniq)).astype(float)
    rng = np.random.default_rng(seed)
    boots = {"DM": [], "IPS": [], "SNIPS": [], "DR": []}
    for _ in range(n_boot):
        s = rng.integers(0, len(uniq), len(uniq))
        wsum = np.bincount(s, minlength=len(uniq)).astype(float)
        n = (cnt * wsum).sum()
        boots["DM"].append((sums["dm"] * wsum).sum() / n)
        boots["IPS"].append((sums["ips"] * wsum).sum() / n)
        boots["SNIPS"].append((sums["ips"] * wsum).sum() / (sums["w"] * wsum).sum())
        boots["DR"].append((sums["dr"] * wsum).sum() / n)
    for k, v in boots.items():
        est[f"{k}_lo"], est[f"{k}_hi"] = np.percentile(v, [2.5, 97.5])
    return est


def boot_diff(c1: dict, c2: dict, users: np.ndarray, key="dr", n_boot=500, seed=0):
    """Paired cluster-bootstrap CI for the difference in DR value between two policies."""
    d = c1[key] - c2[key]
    uniq, inv = np.unique(users, return_inverse=True)
    s_d = np.bincount(inv, weights=d, minlength=len(uniq))
    cnt = np.bincount(inv, minlength=len(uniq)).astype(float)
    rng = np.random.default_rng(seed)
    bs = []
    for _ in range(n_boot):
        s = np.bincount(rng.integers(0, len(uniq), len(uniq)), minlength=len(uniq)).astype(float)
        bs.append((s_d * s).sum() / (cnt * s).sum())
    lo, hi = np.percentile(bs, [2.5, 97.5])
    return d.mean(), lo, hi


def dr_pseudo_outcomes(MU: np.ndarray, Q: np.ndarray, a: np.ndarray, r: np.ndarray, clip=20.0) -> np.ndarray:
    """Doubly-robust pseudo-outcome for every arm: Gamma(x,k) = q(x,k) + 1[a=k]/mu(k|x) * (r - q(x,k))."""
    n, K = Q.shape
    G = Q.copy()
    idx = np.arange(n)
    w = np.minimum(1.0 / MU[idx, a], clip)
    G[idx, a] += w * (r - Q[idx, a])
    return G


def fit_pseudo(X: np.ndarray, G: np.ndarray, seed=0, cat=None):
    """Regress each arm's DR pseudo-outcome on context (DR-learner for policy learning)."""
    models = []
    for k in range(G.shape[1]):
        reg = HistGradientBoostingRegressor(max_iter=200, learning_rate=0.05, max_leaf_nodes=15,
                                            min_samples_leaf=200, l2_regularization=1.0,
                                            categorical_features=cat, random_state=seed)
        models.append(reg.fit(X, G[:, k]))
    return models


def greedy_policy(score: np.ndarray, MU: np.ndarray, eps=SUPPORT_EPS) -> np.ndarray:
    """Deterministic argmax over arms with behaviour support >= eps (BCQ-style constraint)."""
    s = np.where(MU >= eps, score, -np.inf)
    pi = np.zeros_like(score)
    pi[np.arange(len(s)), s.argmax(1)] = 1.0
    return pi
