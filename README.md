# AI Tutor: Hyper-Personalized Adaptive Learning Engine 🎓

> **Research results:** [Engagement, immediate learning, or durable learning? An off-policy audit of a patented hybrid tutor recommender](research/paper/draft.md)
>
> We rebuilt the patented hybrid recommender (SVD + TF-IDF + recency-weighted engagement + K-Means) and evaluated it offline on 22k EdNet learners and on OULAD, using doubly-robust off-policy estimators validated on semi-synthetic data:
> - It performs on par with learners' own choices.
> - Learning-tuned policies raise immediate learning by about 4 points, but only about 0.5 points of that survives to the next day.
> - Within practice, easy questions buy engagement at a learning cost.
> - The findings replicate across 3 learner samples.
>
> **[Interactive demo](https://preksha2166.github.io/Engagement-vs-Learning/)** · [Paper](https://preksha2166.github.io/Engagement-vs-Learning/paper.html) · Code, figures and tables in [`research/`](research/README.md).

AI Tutor is a modern LMS built for the AI era. It transforms static syllabi (PDFs) into dynamic, multi-level learning paths using Gemini 3 Flash.

## ✨ Core Features
- **Syllabus-to-Dashboard Parser:** Uses LLM-driven RAG to extract hierarchy from PDFs.
- **Adaptive Difficulty Logic:** Automatically categorizes students as *Beginner*, *Medium*, or *Intelligent* based on quiz performance.
- **The Socratic AI Tutor:** A contextual chatbot that knows your current chapter and proficiency level before answering.
- **Teacher Analytics:** A "Heatmap of Confusion" that alerts teachers when a specific topic (e.g., Physics 1.2) is causing widespread failure.

## 🛠️ Tech Stack
- **Frontend:** Next.js 14, Tailwind CSS, Framer Motion, Lucide React.
- **Backend:** Node.js (API Routes).
- **AI Model:** Gemini 3 Flash (via context-aware system prompts).
- **Persistence:** LocalStorage (State Sync).

## 🧠 The "Adaptive" Algorithm
1. **Beginner (<40%):** Focuses on foundational videos & conceptual definitions.
2. **Medium (40-80%):** Triggers the "Hint-based" practice engine for application.
3. **Intelligent (>80%):** Unlocks "One-Shot" quick revision materials for efficiency.

