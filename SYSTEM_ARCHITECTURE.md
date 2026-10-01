# AI Tutor — System Architecture

## 1. Goal of this document

Defines how the pieces fit together: what talks to what, where data lives, and what happens on each major user action. Keep this updated as the source of truth when you're mid-build and lose track of the big picture.

---

## 2. High-level architecture

```mermaid
graph TB
    subgraph "Frontend (Next.js, React 19)"
        SSW["Student Setup Wizard"]
        SD["Student Dashboard"]
        TD["Teacher Dashboard"]
        QM["Quiz Modal"]
        TC["Tutor Chat"]
    end

    subgraph "Next.js API Routes"
        A1["api/parse-syllabus"]
        A2["api/generate-quiz"]
        A3["api/tutor-chat"]
        A4["api/curate-resources"]
        A5["api/progress"]
    end

    subgraph "Data Layer"
        DB[("Postgres via Supabase")]
        ST[("Supabase Storage — PDFs")]
    end

    subgraph "External Services"
        GEM["Gemini API"]
        YT["YouTube Data API v3"]
    end

    SD --> A1
    SD --> A2
    SD --> A3
    SD --> A4
    SD --> A5
    SSW --> A1
    TD --> A5
    TD --> A4
    QM --> A2
    TC --> A3

    A1 --> GEM
    A2 --> GEM
    A3 --> GEM
    A4 --> YT
    A4 --> GEM

    A1 --> DB
    A1 --> ST
    A2 --> DB
    A3 --> DB
    A4 --> DB
    A5 --> DB
</mermaid>
```

---

## 3. Core data flows

### 3.1 Onboarding → Syllabus Parsing

1. Student fills setup wizard (name, gender, year, branch, college) → written to `users` table.
2. Student uploads syllabus PDF per subject (up to 5).
3. PDF stored in **Supabase Storage**; text extracted server-side (`pdf-parse`).
4. Extracted text sent to **Gemini** with a structured-output prompt → returns `{ chapters: [{ title, subtopics: [...] }] }`.
5. Response validated against a **Zod schema**. If invalid → retry once with a stricter prompt; if still invalid → fall back to manual entry UI (which you already have).
6. Result written to `subjects` → `chapters` → `subtopics` tables.

### 3.2 Dashboard → Resource Curation

1. Student opens a subtopic for the first time.
2. API checks `resources` table — if resources already cached for this subtopic + difficulty tier, return them (avoid re-calling external APIs every visit).
3. If not cached:
   - Call **YouTube Data API** (`search.list`, query = subtopic title + subject + difficulty keyword), pull top 3 by relevance/view count.
   - Pull teacher-uploaded PDFs for that subtopic from `resources` where `type = 'pdf' AND uploaded_by = 'teacher'`.
   - Optionally call **Gemini with web grounding** for 2–3 article links.
4. Cache combined result in `resources` table keyed by `(subtopic_id, difficulty_tier)`.

### 3.3 Chapter Completion → Quiz → Adaptive Tier

1. Student finishes all subtopics in a chapter → "Take Quiz" unlocks.
2. `/api/generate-quiz` called with `subtopic_ids` for that chapter → **Gemini generates 5 structured questions** (cached per chapter so it's not regenerated every attempt unless you want variation).
3. Student submits answers → **score computed server-side** (never trust client-side scoring).
4. Score → tier mapping (see Implementation doc) written to `quiz_attempts` and `student_progress`.
5. Tier change triggers re-curation: next time student opens a subtopic in that subject, resources are filtered/fetched at the new difficulty tier.

### 3.4 Teacher View

1. Teacher dashboard queries `student_progress` joined with `users`, aggregated by subject/chapter.
2. Renders per-student score table + class-wide chapter completion chart.
3. Teacher uploads PPT/PDF/PYQ → stored in **Supabase Storage**, row in `resources` with `uploaded_by_teacher_id`.

---

## 4. Component responsibilities (keep boundaries clean)

| Layer | Responsibility | Must NOT do |
|-------|---------------|-------------|
| **Frontend** | Render state, collect input, optimistic UI | Call Gemini/YouTube directly, trust client-computed scores |
| **API routes** | Validate input, orchestrate external calls, write to DB | Contain UI logic |
| **Gemini calls** | Structured generation only (syllabus parse, quiz gen, chat) | Be trusted blindly — always validate JSON output |
| **Database** | Single source of truth for all state | — |

---

## 5. Why these boundaries matter for your story

Every quiz score must be computed server-side and stored in a real database — this is the difference between "demo" and "product" in an interview. If a reviewer can edit LocalStorage to give themselves 100%, that's an instant credibility hit. Keeping AI calls structured-output-only (not free text parsed with regex) is also the detail that signals you know how to use LLMs in production rather than as a toy.
