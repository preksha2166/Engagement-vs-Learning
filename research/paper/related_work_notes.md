# Related-work notes (checked 2026-12-25)

Sources come from quick searches. Read the full papers before citing them in a submission.

## Closest prior work and how we differ
| Work | What it does | Our difference |
|---|---|---|
| Girard, Minn, Bouzeghoub, Vie — *Counterfactual learning of new adaptive instructional policies using logged data*, arXiv 2606.23015 (Jun 2026) | Offline contextual bandit; Rasch proficiency–difficulty scale; continuous stochastic bandit; beats logged policy on 4 datasets | Reward is a challenge/attainability proxy; we compare an **engagement** objective with a **learning** objective explicitly and trace the frontier. We also audit a specific patented hybrid recommender and zero-shot LLM policies |
| OBER — *An Outcome-Based Educational Recommender System*, arXiv 2509.18186 | Single mobile app: CF maximises retention but not mastery; expert trajectory gives the best learning | Single-app online observation; we use two large public datasets, off-policy estimators with bootstrap CIs, a semi-synthetic validation, and learned multi-objective policies |
| *Personalized Recommendations in EdTech: RCT*, arXiv 2208.13940 | Engagement-optimised recommendations raise engagement by more than 60%; learning not measured | We measure learning proxies, including real assessment scores in OULAD |
| Askarbekuly & Luković review (via arXiv 2407.09500 context) | Rating/relevance is the most common target; fewer than half of papers optimise learning metrics | Motivates H5 (NDCG ≠ learning) |
| Bandit recommenders with skill-gain reward, arXiv 2602.04347 | Contextual Thompson sampling with skill-gain reward | Online bandit proposal; we do offline learning plus OPE and an engagement-vs-learning comparison |
| Schmucker et al., arXiv 2508.00270 | Bandits plus OPE on ~43k tutoring assistance actions; trade-offs between outcomes | Assistance actions in a tutor; we study content-recommendation arms and a hybrid recommender |
| Off-policy evaluation in ITS (NSF PAR 10570149) | OPE/OPS demand in RL for ITS | Methodological support |

## LLM-related context
- LLM knowledge tracing in 2026 is a crowded area (LLM-KT, ACL Findings 2026; Thinking-KT, arXiv 2601.01708; L-HAKT, arXiv 2602.22879; RAG-KT, arXiv 2604.10960). We use a classic GRU-based DKT and do not claim novelty in knowledge tracing.
- LLM tutors vs ITS adaptivity: arXiv 2504.05570 (LLMs unlikely to match ITS learning benefits); synthesis arXiv 2610.15692.
- Simulated students: arXiv 2601.04025 (prompting weak), arXiv 2605.12748 (misconception sycophancy), StudentSim (NeurIPS 2026). These motivate our choice of a statistical semi-synthetic check instead of LLM simulators.

## Classic references to cite
- EdNet: Choi et al., 2020 (AIED). OULAD: Kuzilek, Hlosta & Zdrahal, 2017 (Scientific Data).
- DKT: Piech et al., 2015. PFA: Pavlik, Cen & Koedinger, 2009.
- Matrix factorisation: Koren, Bell & Volinsky, 2009. TF-IDF: Salton & Buckley, 1988.
- IPS: Horvitz & Thompson, 1952. SNIPS: Swaminathan & Joachims, 2015. DR: Dudík, Langford & Li, 2011. Cross-fitting: Chernozhukov et al., 2018.
- Behaviour-constrained offline RL: Fujimoto, Meger & Precup, 2019 (BCQ).
- Learning-styles critique: Pashler, McDaniel, Rohrer & Bjork, 2008.
