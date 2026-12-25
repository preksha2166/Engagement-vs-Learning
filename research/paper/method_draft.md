# Method (draft)

## 3.1 The patented hybrid recommender
We reproduce the recommendation module of the tutor-system patent (Indian complete specification,
filed 28 June 2025). It scores every candidate item *i* for learner *u* at time *t* as

score(u,i,t) = Σ_k w_k(u,t) · z_k(u,i,t) + β_level · 1[band(i) = level(u,t)] + β_style · 1[format(i) = style(u,t)]

with four components z_k, each z-normalised across items:

- **CF:** matrix factorisation by truncated SVD (k = 32) of the train-user × item log-count matrix. The learner vector is the recency-decayed sum of the factors of items they have used (item-based fold-in).
- **CB:** TF-IDF over item metadata tokens (concept tags, TOEIC part, format) and cosine similarity to the learner's recency-decayed TF-IDF profile.
- **PREF:** the patent's preference score. For each content type it is 0.6 × recency-weighted interaction-count share + 0.4 × recency-weighted time share. The recency decay is exponential with a half-life of 50 activities.
- **CLU:** item popularity within the learner's K-Means engagement cluster (k = 4, fitted on train users over eight engagement features). This implements "updating the recommendation module with clustering insights".

**Level** follows claim 4: beginner, intermediate or advanced when the recent quiz score is below 50, between 50 and 80, or above 80. It boosts bundles in the matching difficulty band (empirical accuracy ≥ .75, .55–.75, < .55).

**Style** follows claim 1. A learner is "visual" when more than half of their reading/watching time is on video lectures rather than text explanations. Visual learners get lectures boosted, textual learners get question bundles boosted.

**Dynamic weights** start from (0.4, 0.3, 0.2, 0.1) for CF, CB, PREF and CLU. They are updated from recent interactions:
- w_k ∝ base_k · exp((m_k − 0.5)/0.1)
- m_k is an exponential moving average (rate 0.3) of the percentile that component *k* gave the items the learner actually chose.

The patent leaves every numeric constant open. We fix them as above, report them, and test the main conclusions for sensitivity to them.

## 3.2 From recommendations to decisions
A *decision* is the start of a question bundle or lecture. The **arm** is the format crossed with difficulty relative to current mastery:
- {Q-hard, Q-mid, Q-easy, L-weak, L-mid, L-strong}
- The mastery band comes from a policy knowledge-tracing model's predicted probability of success on the item's concepts: < .55, .55–.75, > .75.

The policy KT model is a GRU over the learner's graded answers and lecture views. Its targets are described only by concept tags and part, so it scores lectures as well as questions.

Any recommender induces an arm policy π(a|x): the share of its top-10 items that fall in each arm.

## 3.3 Rewards
- **Engagement** (what the patent optimises): E = 0.6·min(n_after,20)/20 + 0.4·min(time,600 s)/600, where n_after is the number of further activities in the same session.
- **Learning:** L = mean over the next same-concept answers within 7 days of [correct − p̂_PFA], where p̂_PFA is the probability that an **independent** performance-factor-analysis model assigns those answers using only information available *before* the decision.
  - PFA features: log success, failure and lecture counts per concept, plus item difficulty, fitted on train users.
  - L = 0 when no follow-up is observed, which is a conservative choice.
  - Because the evaluator is a different model family from the policy KT model, a policy cannot simply game its own learner model.
- **Durable learning (L24):** the same construction, but counting only the first same-concept answer at least 24 h after the activity (within the following 7 days). The immediate follow-up after a lecture is typically under one minute later (median), so L partly measures short-term priming. L24 targets retention.
- **OULAD:** E = log(1 + clicks next week). L = the next assessment score (0 if not submitted) minus the student's prior mean score. As a validity check, mean L is ordered Distinction > Pass > Fail > Withdrawn.

## 3.4 Policy learning
On train users we fit per-arm gradient-boosted regressors q̂_E(x,a) and q̂_L(x,a). The learned policy is

π_λ(x) = argmax_{a : μ̂(a|x) ≥ 0.02}  λ·q̂_L(x,a)/σ_L + (1−λ)·q̂_E(x,a)/σ_E,  λ ∈ {0, 0.1, …, 1}

The support constraint keeps the policy where the logged data are informative, in the spirit of behaviour-constrained offline RL.

## 3.5 Off-policy evaluation
Values are estimated on **test users**, who are disjoint from the users used for policy learning.
- The behaviour model μ̂(a|x) (gradient-boosted classifier, propensity floor 0.005) and the outcome models q̂(x,a) are **cross-fitted** in two user folds within the test set.
- Estimators:
  - DM = mean Σ_a π(a|x) q̂(x,a)
  - IPS = mean w·r
  - SNIPS = Σ w·r / Σ w
  - DR = mean[Σ_a π(a|x) q̂(x,a) + w·(r − q̂(x,a_obs))], with w = π(a_obs|x)/μ̂(a_obs|x)
- **Headline estimator: DR with importance weights clipped at 20**, with a regularised boosting propensity model (150 trees, 15 leaves, min. 200 samples per leaf, L2 = 1).
  - The semi-synthetic benchmark showed that unclipped DR overestimates support-constrained learned policies by about 30%. Those policies concentrate on arms with μ ∈ [0.02, 0.05], where E[1/μ̂] > 1/μ (Jensen).
  - Clipped DR had bias ≤ 0.0003 on learned and patented policies.
  - Unclipped DR, IPS and SNIPS are reported alongside.
- 95% CIs come from 200–500 bootstrap resamples **of users**, which respects within-user dependence. Differences between policies use paired bootstraps.
- We also report the **off-support mass**: the expected share of a policy's choices on arms with μ̂ < 0.02, where its value is mostly extrapolated by the outcome model.
- We report the effective sample size of the importance weights.

**Identification** assumes no unmeasured confounding given the context x: learner history, patent signals and an 8-dimensional PCA of the policy-KT state. We also assume positivity on the arms the target policy uses.

**Semi-synthetic validation.**
- We keep 120k real test contexts and draw actions from a known behaviour policy and rewards from known outcome functions plus Gaussian noise (both fitted on train users).
- We then check bias, RMSE, CI coverage and policy-ranking agreement (Kendall's τ) of each estimator against the exact true values.

## 3.6 Practice-only analysis
Lectures are 3.5% of logged decisions. To separate the *difficulty* decision, which is well supported, from the *format* decision, which is poorly supported, we repeat the evaluation with every policy restricted to {Q-hard, Q-mid, Q-easy}. Recommender policies are renormalised over these arms.

## 3.7 Sensitivity to the patent's open constants
We re-run the hybrid on 25% of test users with five alternative settings: equal base weights, CF-heavy weights, half-life 20 or 200 activities, and no level/style boosts. We re-evaluate each.

## 3.8 LLM as the policy
A zero-shot LLM (gemini-3.5-flash-lite, temperature 0, JSON output; the free tier of gemini-3.6-flash allowed only 20 requests per day) receives a plain-language profile of each learner and the six arm descriptions. It picks one arm under three framings: neutral, learning-explicit and engagement-explicit.
- It runs on 1,200 random test decisions, in batches of 50 learners per call.
- Its choices are evaluated with the same cross-fitted DR machinery as every other policy on the same subset.
- Raw responses are logged for reproducibility.
