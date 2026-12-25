"""Zero-shot LLM as the recommendation policy, evaluated with the same OPE machinery.

The LLM sees a plain-language learner profile and the six arms, and picks one arm per student.
Three framings: neutral ("best next activity"), learning-explicit, engagement-explicit.

Outputs: PROCESSED/llm_raw.jsonl, TABLES/llm_policy.csv, FIGURES/frontier_llm.png
"""
import json
import re
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd

from config import SUFFIX, FIGURES, PROCESSED, RESEARCH_ROOT, SEED, TABLES
from ope import ARM_NAMES, N_ARMS, boot_diff, contributions, greedy_policy, prepare, summarize

import os

# gemini-3.6-flash's free tier allows only 20 requests/day; flash-lite is used for the full run.
MODEL = os.environ.get("LLM_MODEL", "gemini-3.5-flash-lite")
N_SUBSET = int(os.environ.get("LLM_N", 1200))
BATCH = 50
CALLS_ONLY = os.environ.get("LLM_CALLS_ONLY") == "1"


class QuotaExhausted(RuntimeError):
    pass
ENV = RESEARCH_ROOT.parent / ".env.local"

ARM_TEXT = [
    "0: Practice questions on a concept the student is WEAK in (predicted success below 55%) - challenging",
    "1: Practice questions on a concept with MEDIUM mastery (predicted success 55-75%)",
    "2: Practice questions on a concept the student has largely MASTERED (predicted success above 75%) - comfortable review",
    "3: A video lecture on a concept the student is WEAK in (predicted success below 55%)",
    "4: A video lecture on a concept with MEDIUM mastery",
    "5: A video lecture on a concept the student has largely MASTERED",
]
FRAMING = {
    "LLM (neutral)": "Choose the single best next activity for each student.",
    "LLM (learning-explicit)": ("Choose, for each student, the next activity that will most improve their long-term "
                                "learning, measured by how well they answer future questions on these concepts - even "
                                "if it is harder, shorter or less enjoyable."),
    "LLM (engagement-explicit)": ("Choose, for each student, the next activity that will keep them studying the "
                                  "longest and most actively in this session."),
}


def api_key() -> str:
    for line in open(ENV, encoding="utf-8"):
        if line.startswith("GEMINI_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"')
    raise RuntimeError("GEMINI_API_KEY missing")


def profile(r) -> str:
    level = ["beginner", "intermediate", "advanced"][int(r.level)]
    return (f"id={r.llm_id}: {int(np.expm1(r.log_n_prev))} prior activities; overall accuracy {r.acc_cum*100:.0f}%; "
            f"recent quiz score {r.recent_score*100:.0f}% ({level}); {r.lecture_ratio*100:.0f}% of past activities were "
            f"video lectures; {r.visual_share*100:.0f}% of reading/watching time on video vs text explanations; "
            f"{np.expm1(r.log_gap_s)/60:.0f} min since previous activity; activity #{int(r.sess_pos)+1} of this session")


def call(prompt: str, key: str, tries=6) -> str:
    body = json.dumps({"contents": [{"role": "user", "parts": [{"text": prompt}]}],
                       "generationConfig": {"temperature": 0, "responseMimeType": "application/json"}}).encode()
    for t in range(tries):
        req = urllib.request.Request(
            f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent", data=body,
            headers={"Content-Type": "application/json", "x-goog-api-key": key})
        try:
            r = json.load(urllib.request.urlopen(req, timeout=180))
            return "".join(p.get("text", "") for p in r["candidates"][0]["content"]["parts"] if not p.get("thought"))
        except urllib.error.HTTPError as e:
            msg = e.read().decode("utf-8", "ignore")
            if e.code == 429 and "PerDay" in msg:
                raise QuotaExhausted(msg[:200])
            time.sleep(min(60, 5 * 2 ** t))
        except (urllib.error.URLError, TimeoutError, KeyError):
            time.sleep(min(60, 5 * 2 ** t))
    return ""


def build_prompt(instr: str, rows: pd.DataFrame) -> str:
    return ("You are the recommendation engine of an English-test (TOEIC) tutoring app. "
            f"{instr}\n\nAvailable activities (choose by number):\n" + "\n".join(ARM_TEXT) +
            "\n\nStudents:\n" + "\n".join(profile(r) for r in rows.itertuples()) +
            '\n\nReturn JSON only: {"choices": [{"id": <student id>, "arm": <0-5>}, ...]} with one entry per student.')


def main() -> None:
    t0 = time.time()
    key = api_key()
    dec = prepare(pd.read_parquet(PROCESSED / "decisions.parquet")).set_index("dec_id", drop=False)
    cache = np.load(PROCESSED / f"ope_cache{SUFFIX}.npz")
    ids = cache["dec_id"]
    te = dec.loc[ids].reset_index(drop=True)
    # The evaluated subset is fixed by stable keys (user, act_idx) so LLM calls stay valid if the
    # decision table is rebuilt with more decisions per user.
    subset_path = PROCESSED / "llm_subset.parquet"
    if subset_path.exists():
        keys = pd.read_parquet(subset_path)
        pos_of = {k: i for i, k in enumerate(zip(te.user, te.act_idx))}
        sub = np.array([pos_of[k] for k in zip(keys.user, keys.act_idx)])
    else:
        rng = np.random.default_rng(SEED)
        sub = np.sort(rng.choice(len(te), size=N_SUBSET, replace=False))
        te.iloc[sub][["user", "act_idx"]].to_parquet(subset_path, index=False)
    ts = te.iloc[sub].reset_index(drop=True)
    ts["llm_id"] = keys.llm_id.to_numpy() if subset_path.exists() and "llm_id" in keys else ts.dec_id.to_numpy()

    raw_path = PROCESSED / f"llm_raw_{MODEL}_b{BATCH}.jsonl"
    done = {}
    if raw_path.exists():
        for line in open(raw_path, encoding="utf-8"):
            j = json.loads(line)
            done[(j["framing"], j["batch"])] = j["text"]
    jobs = [(f, b) for b in range(0, N_SUBSET, BATCH) for f in FRAMING if (f, b) not in done]
    print(f"{len(jobs)} LLM calls to make")

    def work(job):
        f, b = job
        return f, b, call(build_prompt(FRAMING[f], ts.iloc[b:b + BATCH]), key)

    quota_hit = False
    with open(raw_path, "a", encoding="utf-8") as fh:
        for job in jobs:
            try:
                f, b, text = work(job)
            except QuotaExhausted as e:
                print(f"daily quota exhausted after {len(done)} calls: {e}")
                quota_hit = True
                break
            if text:
                done[(f, b)] = text
                fh.write(json.dumps({"framing": f, "batch": b, "model": MODEL, "text": text}) + "\n")
                fh.flush()
            time.sleep(4)  # stay under the free-tier per-minute limit
    print(f"LLM calls finished: {len(done)} batches ({time.time()-t0:.0f}s), quota_hit={quota_hit}")
    if CALLS_ONLY:
        return

    choice = {f: np.full(N_SUBSET, -1) for f in FRAMING}
    pos = {int(d): i for i, d in enumerate(ts.llm_id)}
    for (f, b), text in done.items():
        try:
            for c in json.loads(text)["choices"]:
                i = pos.get(int(c["id"]))
                if i is not None and 0 <= int(c["arm"]) < N_ARMS:
                    choice[f][i] = int(c["arm"])
        except (json.JSONDecodeError, KeyError, TypeError, ValueError):
            m = re.findall(r'"id":\s*(\d+),\s*"arm":\s*(\d)', text or "")
            for d, a in m:
                if int(d) in pos:
                    choice[f][pos[int(d)]] = int(a)

    # ---------- evaluate on the subset with the main study's cross-fitted nuisances ----------
    covered = np.all([choice[f] >= 0 for f in FRAMING], axis=0)
    print(f"decisions with a choice under every framing: {covered.sum()} / {N_SUBSET}")
    sub, ts = sub[covered], ts[covered].reset_index(drop=True)
    choice = {f: ch[covered] for f, ch in choice.items()}
    N_EVAL = int(covered.sum())
    MU, QE, QL = cache["MU"][sub], cache["QE"][sub], cache["QL"][sub]
    MU_pol, QE_pol, QL_pol = cache["MU_pol"][sub], cache["QE_pol"][sub], cache["QL_pol"][sub]
    sE, sL = float(cache["sE"]), float(cache["sL"])
    hyb = pd.read_parquet(PROCESSED / "hybrid_policies.parquet").set_index("dec_id").loc[ts.dec_id]
    a = ts.arm.to_numpy()
    users = ts.user.to_numpy()
    pols = {"Patented hybrid": hyb[[f"patented_p{k}" for k in range(N_ARMS)]].to_numpy(),
            "Uniform random": np.full((N_EVAL, N_ARMS), 1 / N_ARMS)}
    TE_pol, TL_pol = cache["TE_pol"][sub], cache["TL_pol"][sub]
    tE, tL = float(cache["tE"]), float(cache["tL"])
    for lam in (0.0, 0.5, 1.0):
        pols[f"DR-learner lambda={lam:.1f}"] = greedy_policy(lam * TL_pol / tL + (1 - lam) * TE_pol / tE, MU_pol)
    rows = []
    for f, ch in choice.items():
        ok = ch >= 0
        pi = np.full((N_EVAL, N_ARMS), 1 / N_ARMS)
        pi[ok] = np.eye(N_ARMS)[ch[ok]]
        pols[f] = pi
        rows.append({"policy": f, "parsed_frac": ok.mean(),
                     **{f"share_{ARM_NAMES[k]}": float((ch[ok] == k).mean()) for k in range(N_ARMS)}})
    mix = pd.DataFrame(rows)
    res = []
    cc = {(name, r): contributions(pi, a, ts[r].to_numpy(), MU, Q) for name, pi in pols.items()
          for r, Q in (("E", QE), ("L", QL))}
    diffs = []
    for name in pols:
        if name == "Patented hybrid":
            continue
        for r in ("E", "L"):
            d, lo, hi = boot_diff(cc[(name, r)], cc[("Patented hybrid", r)], users, n_boot=1000, seed=SEED)
            diffs.append({"policy": name, "reward": r, "diff_vs_patented": d, "lo": lo, "hi": hi})
    pd.DataFrame(diffs).to_csv(TABLES / f"llm_policy_diff{SUFFIX}.csv", index=False)
    print(pd.DataFrame(diffs).round(4).to_string())
    logged = {"policy": "Logged (behaviour)"}
    for r, Q in (("E", QE), ("L", QL)):
        rew = ts[r].to_numpy()
        logged[f"{r}_DR"] = rew.mean()
    for name, pi in pols.items():
        row = {"policy": name}
        for r, Q in (("E", QE), ("L", QL)):
            est = summarize(contributions(pi, a, ts[r].to_numpy(), MU, Q), users, n_boot=300, seed=SEED)
            row.update({f"{r}_{k}": est[k] for k in ("DR", "DR_lo", "DR_hi", "IPS", "SNIPS", "ESS_frac")})
        res.append(row)
    res = pd.DataFrame(res + [logged]).merge(mix, on="policy", how="left")
    res.to_csv(TABLES / f"llm_policy{SUFFIX}.csv", index=False)
    print(res.round(4).to_string())

    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(7, 5))
    for _, r in res.iterrows():
        if "E_DR_lo" in r and not np.isnan(r.get("E_DR_lo", np.nan)):
            ax.errorbar(r.E_DR, r.L_DR, xerr=[[r.E_DR - r.E_DR_lo], [r.E_DR_hi - r.E_DR]],
                        yerr=[[r.L_DR - r.L_DR_lo], [r.L_DR_hi - r.L_DR]], fmt="o", capsize=2, alpha=0.8)
        else:
            ax.plot(r.E_DR, r.L_DR, "D")
        ax.annotate(r.policy, (r.E_DR, r.L_DR), textcoords="offset points", xytext=(5, 4), fontsize=7)
    ax.set_xlabel("Engagement value (DR)")
    ax.set_ylabel("Learning value (DR)")
    ax.set_title(f"Zero-shot LLM ({MODEL}) vs learned and patented ({N_EVAL} test decisions)")
    ax.grid(alpha=0.3)
    fig.tight_layout()
    fig.savefig(FIGURES / f"frontier_llm{SUFFIX}.png", dpi=180)
    print(f"done ({time.time()-t0:.0f}s)")


if __name__ == "__main__":
    main()
