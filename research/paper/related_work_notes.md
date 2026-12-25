# Related-work notes (checked 2026-12-25)

All arXiv, ACL, NSF and Crossref entries below were verified at the source on 25 December 2026: titles, authors and the abstract claims we rely on. The full reference list is in `draft.md`.

## Closest prior work and how we differ
| Work | What it does | Our difference |
|---|---|---|
| Girard, Minn, Bouzeghoub, Vie — *Counterfactual learning of new adaptive instructional policies using logged data*, arXiv 2606.23015 (Jun 2026) | Offline contextual bandit; Rasch proficiency–difficulty scale; continuous stochastic bandit; beats logged policy on 4 datasets | Reward is a challenge/attainability proxy; we compare an **engagement** objective with a **learning** objective explicitly and trace the frontier. We also audit a specific patented hybrid recommender and zero-shot LLM policies |
| OBER — Askarbekuly et al., *An Outcome-Based Educational Recommender System*, arXiv 2509.18186 | Two-week randomised split test, over 5,700 learners, non-formal e-learning system: CF maximised retention, a fixed expert trajectory gave the highest mastery | One system, two-week randomised test, three fixed methods; we use two large public datasets, off-policy estimators with bootstrap CIs, a semi-synthetic validation, and learned multi-objective policies |
| Agrawal, Athey, Kanodia & Palikot, *Personalized Recommendations in EdTech: RCT*, arXiv 2208.13940 | Children's app RCT: personalised content consumption up about 60%, overall usage up 14%; outcomes are usage, not learning | We measure learning proxies, including real assessment scores in OULAD |
| Askarbekuly & Luković, systematic review of 28 papers, arXiv 2407.09500 | Rating/relevance is the most common target; fewer than half of papers optimise learning metrics | Motivates H5 (NDCG ≠ learning) |
| De Kerpel, Thuy & Benoit, bandit recommender with skill-gain reward, arXiv 2602.04347 | Contextual Thompson sampling, reward = change in estimated skill; evaluated on maths-tutoring logs | Single learning objective; we add an engagement objective, the frontier between them, and validated DR evaluation |
| Schmucker et al., arXiv 2508.00270 | Bandits plus OPE on ~43k tutoring assistance actions; trade-offs between outcomes | Assistance actions in a tutor; we study content-recommendation arms and a hybrid recommender |
| *Get a Head Start: On-Demand Pedagogical Policy Selection in Intelligent Tutoring* (NSF PAR 10570149) | Off-policy policy selection for RL tutors | Methodological support |

## LLM-related context
- LLM knowledge tracing in 2026 is a crowded area (LLM-KT, ACL Findings 2026; Thinking-KT, arXiv 2601.01708; L-HAKT, arXiv 2602.22879; RAG-KT, arXiv 2604.10960). We use a classic GRU-based DKT and do not claim novelty in knowledge tracing.
- LLM tutors vs ITS adaptivity: arXiv 2504.05570 (Borchers & Shou: even the best LLM only marginally mimics ITS adaptivity); synthesis arXiv 2610.15692.
- Simulated students: arXiv 2601.04025 (prompting weak), arXiv 2605.12748 (misconception faithfulness near zero). These motivate our choice of a statistical semi-synthetic check instead of LLM simulators.

## Classic references to cite
- EdNet: Choi et al., 2020 (AIED). OULAD: Kuzilek, Hlosta & Zdrahal, 2017 (Scientific Data).
- DKT: Piech et al., 2015. PFA: Pavlik, Cen & Koedinger, 2009.
- Matrix factorisation: Koren, Bell & Volinsky, 2009. TF-IDF: Salton & Buckley, 1988.
- IPS: Horvitz & Thompson, 1952. SNIPS: Swaminathan & Joachims, 2015. DR: Dudík, Langford & Li, 2011. Cross-fitting: Chernozhukov et al., 2018.
- Behaviour-constrained offline RL: Fujimoto, Meger & Precup, 2019 (BCQ).
- Learning-styles critique: Pashler, McDaniel, Rohrer & Bjork, 2008.
