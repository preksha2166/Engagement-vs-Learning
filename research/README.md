# Engagement, immediate learning, or durable learning? — research code

Offline study of the patented hybrid tutor recommender (Indian patent application *A Tutor System and Method for Providing a Personalized and Adaptive Learning Experience*, filed 28 June 2025). The patent's recommender
combines SVD collaborative filtering, TF-IDF content filtering, recency-weighted engagement ranking,
K-Means engagement clusters and score-based levels. The study compares it with recommendation
policies learned to optimise **learning** rather than **engagement**, using off-policy evaluation on
logged data.

The Next.js app in the parent folder is not part of the study.

## Data
| Dataset | Role | Source |
|---|---|---|
| EdNet-KT3 + contents (Choi et al., 2020; CC BY-NC 4.0) | Primary: 22k sampled users, question bundles and lectures | github.com/riiid/ednet |
| OULAD (Kuzilek et al., 2017; CC BY 4.0) | Secondary: real assessment scores, demographics (fairness) | UCI ML repository #349 |

No raw data is included in this repository. Download the datasets yourself:
- EdNet-KT3 and the contents archive: links in the EdNet README on GitHub (riiid/ednet)
- OULAD: from the UCI Machine Learning Repository (dataset 349)

Put them in a data folder (default `~/aitutor_research_data`, or set `RESEARCH_DATA_ROOT`) laid out as `ednet_kt3.zip`, `ednet_content/contents/*.csv` and `oulad/*.csv`. Then create an environment with `pip install -r requirements.txt` and set `PYTHON` to its interpreter.

**Licences.** The code is released under the MIT licence (see `LICENSE` at the repository root). The MIT licence covers the code only. It grants no rights under the related patent application, and data-derived files follow the dataset licences below.

**Data licences.** EdNet is CC BY-NC 4.0 (Choi et al., 2020) and OULAD is CC BY 4.0 (Kuzilek et al., 2017). The aggregate tables in `outputs/` and the 240-decision sample in `demo/data.js` are derived from them. They are shared with attribution for non-commercial research use under those licences.

## Pipeline
Run `bash run_final.sh` for the reported results, after steps 1–3 below have been run once, or `run_all.ps1` for everything.

| Step | Script | What it does |
|---|---|---|
| 1 | `ednet_load.py` | Samples EdNet-KT3 users straight from the zip |
| 2 | `ednet_build.py` | Events → activities (bundles / lectures / explanations), graded answers, sessions |
| 3 | `kt.py` | Policy knowledge-tracing model (tag-based GRU with difficulty input, test AUC 0.741); states before every activity |
| 4 | `decisions.py` | Logged-bandit table: context, arm (format × difficulty vs mastery), engagement reward, immediate (L) and 24-h-delayed (L24) learning rewards from an independent PFA evaluator |
| 5 | `hybrid.py` | Faithful reproduction of the patented hybrid plus baselines; NDCG/HR/MRR; the arm distribution each recommender induces. `HYB_*` environment variables control the sensitivity variants |
| 6 | `experiments.py` | Direct-method and DR-learner λ sweeps; clipped-DR evaluation with learner-cluster bootstrap; heterogeneity, action mix, off-support mass |
| 7 | `qonly.py` | Practice-only analysis (question-difficulty arms only) |
| 8 | `robustness.py` | Clipping, support threshold, behaviour model, alternative reward definitions |
| 9 | `sensitivity.py` | Sensitivity of the patented hybrid to the constants the patent leaves open |
| 10 | `semisynth.py`, `semisynth_calib.py` | Semi-synthetic validation of the estimators; comparison of estimator variants |
| 11 | `oulad.py` | Replication on OULAD with real assessment scores, plus a fairness audit |
| 12 | `llm_policy.py` | Zero-shot LLM (Gemini flash-lite) as the policy under three framings |
| 13 | `figures.py` | `outputs/results_tables.md` and `outputs/figures/frontier_both.png` |

Set `LREWARD=L24` to run steps 6–9 and 12 with the durable learning reward. Outputs get the suffix `_L24`.

Further scripts:
- `bash run_seeds.sh 101 202` replicates the core pipeline on new learner samples. Outputs go to `outputs/seeds/s<SEED>/`, and `seed_summary.py` builds Table 12.
- `figures_paper.py` draws the paper figures.
- `build_paper_html.py` renders `paper/draft.md` into a self-contained `paper/paper.html`; print it from a browser to get a PDF.

## Key definitions
- **Arms (EdNet):** Q-hard / Q-mid / Q-easy are practice bundles with predicted success <55%, 55–75% and >75%. L-weak / L-mid / L-strong are lectures on concepts with the same mastery bands.
- **Engagement reward E:** 0.6 × (activities that follow in the same session, capped at 20, ÷ 20) + 0.4 × (time on the activity, capped at 600 s, ÷ 600). This mirrors the patent's 60/40 count/time preference score.
- **Learning reward L:** correctness on the next same-concept questions within 7 days minus the probability an independent PFA model assigned them *before* the decision. If there is no follow-up, L = 0. **L24** is the same reward, but only answers at least 24 h after the activity count (durable learning).
- **Learned policies:** per-arm gradient-boosted reward models trained on train users. The policy is the argmax of λ·L̂ + (1−λ)·Ê over arms whose behaviour propensity is at least 0.02.
- **Evaluation:** behaviour and outcome models are cross-fitted within test users, which are disjoint from policy-learning users. The headline estimator is DR with importance weights clipped at 20, chosen on the semi-synthetic benchmark. 95% CIs come from a user-cluster bootstrap.

## Interactive demo
Live at **https://preksha2166.github.io/Engagement-vs-Learning/**, with the paper at `/paper.html`. Or open `demo/index.html` locally. It is a self-contained page that reads `demo/data.js`: pick a real test student, slide between engagement and learning, and switch between immediate and 24-hour learning.

## Write-up
- `paper/draft.md` (also `paper/paper.html`): the full paper draft. All numbers trace to `outputs/results_tables.md`.
- `paper/method_draft.md`: a longer method description.
- `paper/related_work_notes.md`: closest prior work and how this study differs.
