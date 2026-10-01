# AI Tutor: Hyper-Personalized Adaptive Learning Engine 🎓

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

