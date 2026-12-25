# Engagement, Immediate Learning, or Durable Learning? An Off-Policy Audit of a Patented Hybrid Tutor Recommender

*Full draft, 25 December 2026. Every number comes from `research/src` (run `research/run_final.sh`) and is listed in full in `research/outputs/results_tables.md`. Values are doubly-robust (DR) estimates with 95% learner-cluster bootstrap CIs unless stated otherwise.*

---

## Abstract
Educational recommenders are usually tuned to predict what learners will do next. We test whether that also serves learning, using a fully specified system: the hybrid recommender of our tutor-system patent. It combines SVD collaborative filtering, TF-IDF content filtering, a recency-weighted 60/40 count/time preference score, K-Means engagement clusters, score-based levels, a visual/textual style signal and dynamic weights.

We reproduce it on EdNet (22,249 learners; 975,092 recommendation decisions). We compare it with policies learned offline to trade engagement against learning, evaluating all of them on held-out learners with cross-fitted off-policy estimators. A semi-synthetic benchmark with known ground truth shows that standard DR **overestimates** learned policies (Jensen bias in 1/μ̂ on rarely logged actions). A weight-clipped DR estimator removes this bias, and we use it throughout.

Main findings:
1. **The patented hybrid matches learners' own behaviour.** Engagement is 0.302 vs 0.304 and learning 0.014 vs 0.015. This is insensitive to every constant the patent leaves open.
2. **Learned policies raise engagement (+0.022) and immediate learning (+0.040, about 3.8×) over the hybrid,** largely by recommending lectures 25% of the time instead of 0.7%.
3. **Measured at least 24 h later, the learning advantage shrinks to +0.005 [0.004, 0.007],** about one-eighth. The post-lecture gain is mostly short-term priming.
4. **Within practice there is a genuine but mild trade-off.** Easy questions buy engagement (+0.002) at a learning cost (−0.007). The learning-optimal policy shifts to harder questions.
5. **Gains concentrate among beginners.**
6. **The findings replicate across three independent learner samples.**
7. **On OULAD with real graded assessments, a learning-optimised policy raises scores by 0.6 points and lowers next-week clicks by about 9%,** with no demographic group harmed.
8. **A zero-shot LLM recommender beats the hybrid, but asking it explicitly to "maximise learning" makes it *less* effective** than a neutral or engagement-oriented prompt.

The choice of learning proxy, more than the choice of recommender, determines how large the engagement–learning gap appears.

---

## 1. Introduction
Recommenders in education inherit e-commerce objectives: predict the next click, keep learners on the platform. Rating-based relevance is the most common target metric, and fewer than half of educational-recommender studies optimise a learning outcome (Askarbekuly & Luković, 2024). Engagement is a plausible *precondition* of learning, not learning itself. A system can keep students busy with comfortable material that teaches little. How large this tension is in practice, and how to measure it without a randomised trial, is unresolved.

We study the question on the hybrid recommender of our tutor-system patent (Indian complete specification, filed 28 June 2025). Its ranking is driven by interaction counts, time spent and recency, which are engagement signals. It also adjusts difficulty by quiz-score level, which makes it a natural test case.

- **RQ1.** Does the patented hybrid improve on learners' own choices, in engagement or in learning?
- **RQ2.** How much learning does it leave unclaimed, and what does the engagement–learning frontier look like?
- **RQ3.** Who would gain, and through what change in recommendations?
- **RQ4.** How sensitive are the conclusions to the learning proxy and to the off-policy estimator?
- **RQ5.** Do zero-shot LLM recommenders behave like engagement or learning optimisers?

**Contributions.**
1. An open, faithful reproduction of a patented hybrid educational recommender, with sensitivity analysis over its unspecified constants.
2. An offline engagement–learning frontier on two public datasets, using DR policy learning and cross-fitted DR evaluation.
3. Evidence that immediate post-activity correctness, a common learning proxy, overstates learning about eightfold relative to a 24-hour proxy, enough to change conclusions.
4. A semi-synthetic diagnosis of DR overestimation for support-constrained learned policies, with a validated fix and a reporting recommendation (off-support mass).
5. A fairness audit of learning-optimised recommendation, and the first comparison of zero-shot LLM recommenders under engagement- and learning-framed prompts against learned and patented policies.

## 2. Related work
**Engagement vs learning.**
- In an RCT on a children's reading app, personalised recommendations increased consumption of personalised content by about 60% and overall usage by 14%. The outcomes were usage, not learning (Agrawal et al., 2022).
- OBER ran a two-week randomised split test with over 5,700 learners. Collaborative filtering maximised retention, while a fixed expert trajectory achieved the highest mastery (Askarbekuly et al., 2025).
- Contextual Thompson sampling rewarded by estimated skill gain has been evaluated on logs from a mathematics tutoring platform (De Kerpel et al., 2026).

**Offline instructional policies.**
- Girard et al. (arXiv 2606.23015) learn tutoring policies offline as continuous contextual bandits on a Rasch scale, with a challenge-oriented reward.
- Schmucker et al. (arXiv 2508.00270) use bandits and OPE for tutoring assistance and report trade-offs between outcomes.
- We differ by contrasting engagement and learning objectives explicitly, auditing a specific hybrid design, separating immediate from durable learning, and validating estimators semi-synthetically.

**OPE.** IPS (Horvitz & Thompson 1952), SNIPS (Swaminathan & Joachims 2015), DR (Dudík et al. 2011), cross-fitting (Chernozhukov et al. 2018), behaviour constraints (Fujimoto et al. 2019).

**Learner models.**
- DKT (Piech et al. 2015) serves as the policy's learner model.
- PFA (Pavlik et al. 2009) serves as the independent evaluator.
- LLM-based knowledge tracing is active (LLM-KT, Thinking-KT, L-HAKT, RAG-KT, all 2026). We make no knowledge-tracing claims.

**LLMs in tutoring.**
- LLM tutors do not yet match ITS adaptivity (arXiv 2504.05570).
- LLM-simulated students have fidelity problems (arXiv 2601.04025, 2605.12748).
- We therefore use an LLM only as a *policy* and evaluate it with logged data, not simulators.

**Learning styles.** We implement the patent's visual/textual signal as a format preference. We do not claim learning-style matching benefits, which the evidence does not support (Pashler et al. 2008).

## 3. Data
**EdNet-KT3** (Choi et al. 2020, Santa TOEIC app):
- 22,249 sampled learners with at least 40 actions (18.8M events)
- 3.35M question-bundle, 3.48M explanation and 132k lecture activities
- 3.68M graded answers (66.4% correct)
- 293 concept tags

Learners are split 60/40 into train and test, and **all values below are estimated on test learners**, who are disjoint from every model used to learn policies. After a 10-activity warm-up we sample up to 100 decisions per learner: 975,092 decisions, 384,764 of them in test.

**OULAD** (Kuzilek et al. 2017):
- 10M click records, assessment scores and demographics
- 262,648 student-week decisions, each a week of study with a non-exam assessment due within three weeks

## 4. Method
### 4.1 Patented hybrid (claims 1–4)
score(u,i) = Σ_k w_k·z_k(u,i) + β_level·1[band(i) = level(u)] + β_style·1[format(i) = style(u)]

z-normalised components:
- **CF:** truncated SVD (k = 32) of the train user × item log-count matrix, with item-based fold-in of the learner's recency-decayed history.
- **CB:** TF-IDF over item tokens (concept tags, part, format) and cosine similarity to the learner's decayed profile.
- **PREF:** 0.6 × count share + 0.4 × time share per content type, with exponential recency decay (half-life 50 activities).
- **CLU:** popularity within the learner's K-Means engagement cluster (k = 4).

Adjustments:
- **Level:** recent quiz score < 50 / 50–80 / > 80 maps to beginner / intermediate / advanced. It boosts bundles in the matching difficulty band.
- **Style:** "visual" if more than half of watch/read time goes to lectures; boosts lectures for visual learners and questions for textual learners.
- **Dynamic weights:** w_k ∝ base_k · exp((m_k − 0.5)/0.1), where m_k is a moving average of the percentile component *k* gave to the learner's actual choices. Base weights are (0.4, 0.3, 0.2, 0.1). In practice the weights drift toward CF (mean 0.60 / 0.11 / 0.19 / 0.10).

### 4.2 Decisions, arms and rewards
- **Decision:** the start of a question bundle or lecture.
- **Arm:** format × difficulty relative to current mastery: Q-hard / Q-mid / Q-easy and L-weak / L-mid / L-strong. The band comes from the policy KT model's predicted success on the item's concepts (< .55, .55–.75, > .75). The policy KT model is a tag-based GRU with a difficulty input; test AUC .741.
- **Recommender policy:** any recommender induces π(a|x), the share of its top-10 items in each arm.
- **Engagement:** E = 0.6·min(n_after, 20)/20 + 0.4·min(time, 600 s)/600, mirroring the patent's 60/40 score.
- **Immediate learning L:** next same-concept answer within 7 days, scored as correctness minus an independent PFA model's prediction made *before* the decision (PFA test AUC .717). L = 0 if no follow-up.
- **Durable learning L24:** identical, but only answers at least 24 h after the activity count.
- **OULAD:** E = log(1 + next-week clicks); L = next assessment score/100 (0 if not submitted) minus the prior mean. Mean L is ordered Distinction (+.019) > Pass (−.006) > Fail (−.137) > Withdrawn (−.228).

### 4.3 Policy learning
On train learners:
- **Direct-method learner:** per-arm gradient-boosted reward models.
- **DR-learner:** regressions on cross-fitted doubly-robust pseudo-outcomes.

The policy is π_λ(x) = argmax over arms with μ̂(a|x) ≥ 0.02 of λ·L̂/σ_L + (1−λ)·Ê/σ_E, for λ ∈ {0, 0.1, …, 1}.

### 4.4 Evaluation
On test learners:
- The behaviour model (regularised gradient boosting) and outcome models are cross-fitted in two learner folds.
- **Headline estimator: DR with importance weights clipped at 20.** It was chosen on the semi-synthetic benchmark (§5.7).
- Unclipped DR, IPS and SNIPS are reported in `results_tables.md`.
- CIs: 200–500 bootstrap resamples of learners. Differences: paired bootstraps.
- We also report effective sample size and **off-support mass**, the share of a policy's choices on arms with μ̂ < 0.02.

## 5. Results

### 5.1 Reproduction (Table 1)
- Next-activity NDCG@10 on test learners:

  | Recommender | NDCG@10 |
  |---|---|
  | Patented hybrid | 0.0233 |
  | Fixed-weight hybrid | 0.0233 |
  | SVD-CF only | 0.0230 |
  | Cluster popularity | 0.0183 |
  | Popularity | 0.0179 |
  | Preference only | 0.0179 |
  | TF-IDF only | 0.0094 |

- The hybrid beats popularity by 30%, but dynamic weighting adds nothing over fixed weights.
- The hybrid is essentially SVD-CF plus small boosts.

### 5.2 RQ1: the hybrid reproduces behaviour (Table 2a/b)

| Policy | Engagement | Immediate learning L | Durable learning L24 |
|---|---|---|---|
| Logged behaviour | 0.304 | 0.015 | 0.001 |
| **Patented hybrid** | 0.302 [0.300, 0.306] | 0.014 [0.011, 0.016] | 0.001 [−0.001, 0.002] |
| Popularity | 0.302 | 0.013 | 0.001 |
| DR-learner λ = 0 (engagement) | **0.326** | 0.047 | 0.004 |
| DR-learner λ = 1 (learning) | 0.324 | **0.054** | **0.006** |

- The hybrid's action mix shifts toward hard questions (42% vs 26% logged) but almost never recommends lectures (0.7% vs 3.7%).
- Its values are indistinguishable from logged behaviour.
- Five alternative settings of the patent's open constants change its value by at most 0.0005 (Table 8).

### 5.3 RQ2: frontier over the full action space
![Figure 1. Engagement–learning frontiers: EdNet immediate, EdNet durable, OULAD](../outputs/figures/frontier_both.png)

*Figure 1. Learned λ-sweeps (lines) against the patented hybrid and baselines. Left: EdNet, immediate learning. Middle: EdNet, durable learning. Right: OULAD, real assessment scores. Uniform random's EdNet value is largely extrapolated (45% off-support mass).*

Against the hybrid, the learning-optimised DR-learner (λ = 1) gains:
- engagement **+0.022** [0.019, 0.024]
- immediate learning **+0.040** [0.037, 0.042]
- durable learning **+0.005** [0.004, 0.007]

It recommends lectures in 25% of decisions, with only 5% off-support mass.

Along the learned frontier, moving from λ = 0 to λ = 1:
- engagement: −0.002 (−0.7%)
- immediate learning: +0.007 (+15%)
- durable learning: +0.002 (+44%)

The trade-off between the two objectives is mild. The gap between *either* learned policy and the hybrid is much larger.

**Robustness (Table R).** The immediate-learning gain holds without clipping (+0.043), at clip 50 / 10 (+0.042 / +0.039) and with a logistic behaviour model (+0.039). It falls with a stricter support threshold (ε = .05: +0.010; ε = .10: +0.003, still significant). The durable gain behaves the same way (+0.006 unclipped; +0.001 at ε = .10).

**The engagement gain is time on activity, not persistence.** Under "time only" the learned policy gains +0.073. Under "session continues" it **loses** −0.016 [−0.019, −0.014]: lectures are long, and learners are slightly less likely to start another activity afterwards.

### 5.4 RQ2/RQ4: immediate vs durable learning
![Figure 2](../outputs/figures/fig_immediate_vs_durable.png)

*Figure 2. Learning value minus the patented hybrid under the immediate and the 24-hour-delayed proxy (paired 95% CIs).*

- The median gap from a lecture to the next same-concept answer is under one minute (28–63 s across lecture arms): practice items attached to the lecture.
- The learned policy's advantage over the hybrid is +0.040 on L but +0.005 on L24.
- "Always L-mid" scores 0.186 on L but 0.018 on L24.
- So roughly 85–90% of the immediate lecture effect does not persist to the next day.
- Only lectures on medium- or high-mastery concepts keep a positive durable effect. Lectures on weak concepts are neutral to negative (−0.005).

### 5.5 Practice-only: a real, mild trade-off (Table 4a/b)
![Figure 3](../outputs/figures/fig_practice_tradeoff.png)

*Figure 3. Practice-only policies as paired differences from the patented hybrid.*

With every policy restricted to question difficulty, where logged support is good, relative to the hybrid:

| Policy | Engagement | Immediate learning |
|---|---|---|
| Always Q-easy | +0.0024 [0.0009, 0.0037] | −0.0067 [−0.0086, −0.0049] |
| Always Q-hard | −0.0004 (ns) | +0.0031 [0.0014, 0.0049] |
| DR-learner λ = 0 | +0.0027 [0.0014, 0.0040] | −0.0015 (ns) |
| DR-learner λ = 1 | +0.0012 (ns) | +0.0035 [0.0018, 0.0054] |

- The learning-optimal policy raises the Q-hard share from 42% to 58% and cuts Q-easy from 33% to 16%.
- Easy practice is the engagement-optimal, learning-suboptimal choice.
- On L24 the same ordering appears but is borderline (λ = 1: +0.0012 [−0.0000, 0.0027]).

### 5.6 RQ3: who gains (Table 5)
![Figure 4](../outputs/figures/fig_who_gains.png)

*Figure 4. Learning-optimised policy minus patented hybrid, by the patent's quiz-score level.*

Learning-optimised policy minus hybrid:

| Learners | Immediate learning | Durable learning |
|---|---|---|
| Beginners (level 0) | +0.059 | +0.010 [0.007, 0.014] |
| Intermediate (level 1) | +0.038 | +0.004 |
| Advanced (level 2) | +0.016 | +0.001 (ns) |

The same holds by mastery tercile: durable gains of +0.008 and +0.007 for low and mid mastery, +0.002 (ns) for high. The learners the patent's level adjustment targets are the ones a learning-aware policy would help most.

### 5.7 RQ4: estimator validation (Table 7)
Setup: 120k real test contexts, with known reward and behaviour functions fitted on train learners.
- **Unclipped DR** overestimates the learning-optimised policy by +0.0055 and IPS by +0.031.
- **Clipped DR** bias is ≤ 0.0016 for every learned policy and ≤ 0.0003 for the hybrid, with 100% CI coverage.
- Mean lecture propensities were well calibrated under every behaviour model tried (gradient boosting, regularised, isotonic-calibrated, logistic). The bias comes from noise in μ̂ on the low-propensity arms learned policies favour.
- **Ranking agreement with the truth (Kendall τ):** learning, clipped DR .98, SNIPS .85, IPS .77. Engagement, clipped DR .94, IPS .37.

### 5.8 OULAD replication and fairness (Tables 10–11)
**Frontier.** The learning-optimised policy (λ = 1) vs the engagement-optimised one (λ = 0):
- learning **+0.0056** [0.0022, 0.0089], about 0.6 assessment points
- engagement **−0.099** [−0.121, −0.079] log-clicks, about −9%
- it achieves this by raising the quiz share from 19% to 35%

Against logged behaviour, λ = 1 is +1.1 points with similar engagement. "Always quiz" has the highest learning (−0.029) and the lowest engagement (3.09).

**Fairness.** Every group's point estimate is non-negative. The gain is significant for the middle (+0.008) and least-deprived (+0.005) deprivation bands, for non-disabled students and for women (+0.009). It is positive but not significant for the most deprived band (+0.006 [−0.000, 0.013]) and disabled students (+0.012 [−0.006, 0.029]). No group is harmed.

### 5.9 RQ5: zero-shot LLM recommenders (Table 9)
gemini-3.5-flash-lite, 1,197 test decisions. Paired differences from the hybrid:

| Prompt | Engagement | Immediate learning | Durable learning |
|---|---|---|---|
| Neutral | +0.022 [−0.000, 0.048] | +0.032 [0.006, 0.060] | +0.024 [0.003, 0.049] |
| Engagement-explicit | +0.033 [0.007, 0.060] | **+0.043** [0.016, 0.075] | +0.034 [0.015, 0.059] |
| Learning-explicit | +0.014 (ns) | +0.015 (ns) | +0.022 [−0.000, 0.047] |

- Asked to maximise learning, the LLM drops most lectures (from 15% to 7%) and moves toward harder practice.
- Asked for engagement, it recommends lectures and mid-difficulty practice, which scores best on our proxies.
- **Caveats:** a small subset (wide CIs, and the hybrid's durable value is unusually low on it), one model and one prompt per framing.
- The pattern suggests that an LLM's prior about "what helps learning" need not match what helps learning in these logs.

### 5.10 Replication across seeds (Table 12)
We reran the core pipeline under two further seeds: a new random sample of about 22k learners, a new train/test split, and retrained KT, hybrid and policy models. Each value below is listed for seeds 20261225 / 101 / 202:

| Quantity | Value |
|---|---|
| Policy KT AUC | .741 / .738 / .737 |
| Patented hybrid NDCG@10 | .0233 / .0228 / .0228 |
| Popularity NDCG@10 | .0179 / .0175 / .0177 |
| Patented − logged, immediate learning | −.001 / −.002 / −.003 |
| Learning-optimised − patented, immediate learning | **+.040 / +.035 / +.039** |
| Learning-optimised − patented, durable learning | **+.005 / +.003 / +.005** |
| Learning-optimised − patented, engagement | +.022 / +.018 / +.019 |
| Practice: always easy − patented, learning | −.007 / −.004 / −.006 |
| Practice: always easy − patented, engagement | +.002 / +.004 / +.004 |

- Every learning-optimised-vs-patented interval excludes zero in every seed.
- The practice-only durable difference stays within ±0.0012 in all seeds, consistent with §5.5.

## 6. Discussion
**The hybrid models behaviour; it does not change it.** All four components predict the next action, and the dynamic weights converge on CF. The resulting policy, and with it its engagement and learning value, matches what learners already do. The level adjustment is too weak to reach the learning-optimal region, which combines harder practice with more lectures for beginners. The hybrid is a good *behaviour model*, useful as the propensity component of a learning-aware system, but not a learning optimiser.

**Most apparent learning gain is immediate.** Learned policies roughly quadruple immediate learning, mainly through lectures, but about seven-eighths of that advantage is gone a day later. Studies that judge educational recommenders by immediate post-activity correctness may overstate benefits, especially for instruction placed directly before practice. The engagement–learning question cannot be separated from the measurement question.

**The trade-off is real but mild.** Easy practice buys a little engagement at a clear learning cost, and the learning-optimal policy prefers harder items, consistent with desirable-difficulty findings. Across both datasets, engagement and learning are only weakly correlated (r = .04 EdNet, .23 OULAD). Substantial learning value is available at little engagement cost. In EdNet, though, *persistence* (continuing the session) moves against the lecture-heavy learning policy.

**Offline estimators need offline validation.** Unclipped DR overestimates exactly the policies one most wants to evaluate. We recommend that educational OPE studies report a semi-synthetic check and each policy's off-support mass.

**Implications for the patented system.** Three changes are supported by this evidence:
1. Keep the hybrid as the candidate generator and behaviour model.
2. Add a learning-value re-ranker trained with DR on *delayed* outcomes, with a support constraint.
3. Strengthen the level rule toward harder practice and judicious lectures for beginners, and evaluate any change with delayed outcomes and, ultimately, a randomised pilot.

## 7. Limitations
- **No randomised ground truth.** Conclusions rest on no unmeasured confounding given rich history features. Self-selected lecture viewers may differ in motivation. The delayed proxy reduces but does not remove this concern.
- **Proxies.** L and L24 are residual-correctness proxies against a PFA evaluator. L24 observes follow-ups for 34% of decisions; the rest are set to zero gain.
- **Action space.** Six arms, not items. Within-arm item effects are not modelled.
- **Reproduction.** The patent fixes the components, not the constants. We fixed, reported and varied them.
- **Sample.** 22k of 297k EdNet learners. OULAD decisions are weekly and observational.
- **LLM.** One small free-tier model, 1,197 decisions.
- **Seeds.** Headline quantities were replicated on three learner samples and splits (§5.10). Robustness, sensitivity, OULAD and LLM analyses use the main seed only.

## 8. Conclusion
A faithfully reproduced, patented hybrid tutor recommender behaves like its learners. Offline-learned policies find recommendations with higher engagement *and* higher learning, but most of the learning gain is immediate rather than durable. Within practice, the trade-off reduces to a mild preference for harder questions. For learning-aware recommendation the priorities are durable, assessment-based outcomes; validated off-policy estimators reported with support diagnostics; and a randomised pilot comparing a learning-optimised re-ranker with the hybrid.

---
### Reproducibility
- Code: `research/src`. Pipeline: `research/run_final.sh` (bash) or `research/run_all.ps1`.
- Data: EdNet (CC BY-NC 4.0), OULAD (CC BY 4.0).
- Raw LLM responses are logged in `DATA_ROOT/processed/llm_raw_*.jsonl`.
- Hardware: 16-core CPU laptop, no GPU. The full pipeline takes about 45 minutes, excluding LLM calls.

---
## References
All entries were checked against their source (arXiv, ACL Anthology, NSF PAR or Crossref) on 25 December 2026.

- Adak, S., Hazra, R., Mukherjee, K., Bose, D., et al. (2026). Do LLM tutors actually teach? A process-centered synthesis of the tutoring loop. arXiv:2610.15692.
- Agrawal, K., Athey, S., Kanodia, A., & Palikot, E. (2022). Personalized recommendations in EdTech: Evidence from a randomized controlled trial. arXiv:2208.13940.
- Askarbekuly, N., & Luković, I. (2024). Learning outcomes, assessment, and evaluation in educational recommender systems: A systematic review. arXiv:2407.09500.
- Askarbekuly, N., Fayzrakhmanov, T., Babarogić, S., & Luković, I. (2025). An outcome-based educational recommender system. arXiv:2509.18186.
- Borchers, C., & Shou, T. (2025). Can large language models match tutoring system adaptivity? A benchmarking study. arXiv:2504.05570.
- Chernozhukov, V., Chetverikov, D., Demirer, M., Duflo, E., Hansen, C., Newey, W., & Robins, J. (2018). Double/debiased machine learning for treatment and structural parameters. *The Econometrics Journal*, 21(1). doi:10.1111/ectj.12097.
- Choi, Y., Lee, Y., Shin, D., Cho, J., et al. (2020). EdNet: A large-scale hierarchical dataset in education. In *Artificial Intelligence in Education* (LNCS). doi:10.1007/978-3-030-52240-7_13.
- De Kerpel, L., Thuy, A., & Benoit, D. F. (2026). A bandit-based approach to educational recommender systems: Contextual Thompson sampling for learner skill gain optimization. arXiv:2602.04347.
- Do, H., Sonkar, S., & Sachan, M. (2026). Simulating students or sycophantic problem solving? On misconception faithfulness of LLM simulators. arXiv:2605.12748.
- Duan, Z., Yuan, H., & Liu, R. (2026). RAG-KT: Cross-platform explainable knowledge tracing with multi-view fusion retrieval generation. arXiv:2604.10960.
- Dudík, M., Langford, J., & Li, L. (2011). Doubly robust policy evaluation and learning. *ICML*. arXiv:1103.4601.
- Fu, X., Wang, S., Gao, Y., Li, X., et al. (2026). Towards LLM-empowered knowledge tracing via LLM-student hierarchical behavior alignment in hyperbolic space (L-HAKT). arXiv:2602.22879.
- Fujimoto, S., Meger, D., & Precup, D. (2019). Off-policy deep reinforcement learning without exploration. *ICML*. arXiv:1812.02900.
- Girard, S., Minn, S., Bouzeghoub, A., & Vie, J.-J. (2026). Counterfactual learning of new adaptive instructional policies using logged data. arXiv:2606.23015.
- Horvitz, D. G., & Thompson, D. J. (1952). A generalization of sampling without replacement from a finite universe. *Journal of the American Statistical Association*, 47(260). doi:10.1080/01621459.1952.10483446.
- Koren, Y., Bell, R., & Volinsky, C. (2009). Matrix factorization techniques for recommender systems. *Computer*, 42(8). doi:10.1109/MC.2009.263.
- Kuzilek, J., Hlosta, M., & Zdrahal, Z. (2017). Open University Learning Analytics dataset. *Scientific Data*, 4, 170171. doi:10.1038/sdata.2017.171.
- Lee, U., Kim, J. Y., Ju, R., Jung, M., et al. (2026). A training-free large reasoning model-based knowledge tracing framework for unified prediction and prescription (Thinking-KT). arXiv:2601.01708.
- LLM-KT: Enhancing large language models with knowledge tracing via multi-level plug-and-play alignment. (2026). *Findings of ACL 2026*. aclanthology.org/2026.findings-acl.1781.
- Pashler, H., McDaniel, M., Rohrer, D., & Bjork, R. (2008). Learning styles: Concepts and evidence. *Psychological Science in the Public Interest*, 9(3). doi:10.1111/j.1539-6053.2009.01038.x.
- Pavlik, P. I., Cen, H., & Koedinger, K. R. (2009). Performance factors analysis: A new alternative to knowledge tracing. In *AIED 2009*. doi:10.3233/978-1-60750-028-5-531.
- Piech, C., Spencer, J., Huang, J., Ganguli, S., et al. (2015). Deep knowledge tracing. *NeurIPS*. arXiv:1506.05908.
- Salton, G., & Buckley, C. (1988). Term-weighting approaches in automatic text retrieval. *Information Processing & Management*, 24(5). doi:10.1016/0306-4573(88)90021-0.
- Scarlatos, A., Lee, J., Woodhead, S., & Lan, A. (2026). Simulated students in tutoring dialogues: Substance or illusion? arXiv:2601.04025.
- Schmucker, R., Pachapurkar, N., Bala, S., Shah, M., et al. (2025). Learning to optimize feedback for one million students: Insights from multi-armed and contextual bandits in large-scale online tutoring. arXiv:2508.00270.
- Swaminathan, A., & Joachims, T. (2015). The self-normalized estimator for counterfactual learning. *NeurIPS*.
- "Get a head start: On-demand pedagogical policy selection in intelligent tutoring." NSF Public Access Repository, record 10570149.

---
## Appendix A. Patent claim elements and their implementation

| Claim element (patent) | Implemented as | Where |
|---|---|---|
| Hybrid recommendation: collaborative + content-based + preference ranking (cl. 1) | Weighted sum of z-scored CF, CB, PREF and CLU scores | `hybrid.py` |
| SVD matrix factorisation for collaborative filtering (cl. 1, 10) | TruncatedSVD, k = 32, on train-user log counts; item-based fold-in | `hybrid.py` |
| TF-IDF + cosine similarity for content-based filtering (cl. 1, 10) | TF-IDF over concept tags, part and format; cosine to a decayed learner profile | `hybrid.py` |
| Weights adjusted dynamically from recent interactions (cl. 1) | Weights follow an EMA of each component's percentile for chosen items | `hybrid.py` |
| Preference score 60% count / 40% time with exponential recency decay (detailed description) | Per content type, half-life 50 activities | `hybrid.py` |
| Beginner / intermediate / advanced from quiz scores; difficulty up above 80%, down below 50% (cl. 1, 4) | Recent 5-bundle score → level → difficulty-band boost | `decisions.py`, `hybrid.py` |
| Visual vs textual learner (cl. 1) | Video vs text-explanation time share → format boost | `decisions.py`, `hybrid.py` |
| K-Means engagement clusters feeding the recommender (cl. 1) | k = 4 on 8 engagement features → cluster popularity component | `decisions.py`, `hybrid.py` |
| Tracking of engagement time, click-through, quiz performance (cl. 1) | Activity-level durations, session continuation, graded answers | `ednet_build.py`, `decisions.py` |
| Cold start via onboarding, trending and demographics (cl. 3) | Not evaluated: all test decisions come after a 10-activity warm-up | — |
| DBSCAN anomaly detection, NER, RAG, transformer intent detection (cl. 4, 5) | Not evaluated: these concern the chatbot and analytics, not recommendation | — |
| Concurrency-controlled rendering engine, engagement signatures (cl. 8) | Not evaluated: a delivery-layer feature | — |
| Latent behaviour manifold, reinforcement-style controller (cl. 9) | Closest analogue: the learned offline policies (DR-learner) studied here | `experiments.py` |

The audit therefore covers the patent's **recommendation and adaptation core** (claims 1–4 and the method of claim 10). Claim 7's sustained-trend escalation rule is approximated only by the rolling 5-quiz average and is not evaluated separately. It does not cover the conversational or delivery modules.
