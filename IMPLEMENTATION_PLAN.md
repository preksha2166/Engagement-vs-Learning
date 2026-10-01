# AI Tutor — Implementation Plan

Five phases, ordered by **what actually moves your score from 4 → 9.5**. Don't reorder — each phase assumes the previous one is real and working.

---

## Phase 0 — Setup (half a day)

- [ ] Create Supabase project (DB + Auth + Storage).
- [ ] Add Prisma, paste schema from `DATABASE_SCHEMA.md`, run first migration.
- [ ] Get Gemini API key + YouTube Data API key, add to `.env.local` and Vercel env vars.
- [ ] Install Zod, React Query.

---

## Phase 1 — Real AI integration (the highest-leverage phase, ~2-3 days)

**Goal:** all 3 mock API routes make real, validated Gemini calls.

- [ ] **`/api/parse-syllabus`**: extract PDF text → Gemini structured prompt → Zod-validate → write to Subject/Chapter/Subtopic tables. Fallback to manual entry form on validation failure.
- [ ] **`/api/generate-quiz`**: take `chapterId` → Gemini structured prompt → 5 questions with difficulty tags → write to Quiz/QuizQuestion.
- [ ] **`/api/tutor-chat`**: streaming Gemini response, syllabus context injected from DB, not LocalStorage.
- [ ] Add basic retry logic (1 retry on malformed JSON) and a loading state in the UI for each.

> **Done when:** you can upload a real syllabus PDF and get back real chapters/subtopics, generate a real quiz on a real chapter, and chat with context-aware answers — **no mock data anywhere**.

---

## Phase 2 — Real persistence + auth (~2 days)

- [ ] Wire Supabase Auth (email/password or Google) for student + teacher roles.
- [ ] Migrate all LocalStorage reads/writes to API calls backed by Prisma/Postgres.
- [ ] Move quiz scoring server-side (`/api/quiz/submit` computes score, never trust client).
- [ ] Verify multi-user: create 2 student accounts under 1 teacher, confirm data isolation.

> **Done when:** refreshing the browser or logging in from a different device shows the same state. LocalStorage is gone from business logic (fine to keep for pure UI prefs like theme).

---

## Phase 3 — Adaptive logic + resource curation (~2 days)

- [ ] **Quiz score → tier mapping:** 80-100 = ADVANCED, 50-79 = AVERAGE, 0-49 = POOR. Write to `QuizAttempt.tierResult` and update `StudentProgress.currentTier`.
- [ ] **`/api/curate-resources`**: check Resource cache for `(subtopicId, tier)` → if missing, call YouTube API (query includes tier keyword: "advanced", "in-depth" vs "basics", "explained simply") + pull teacher PDFs + optional Gemini-grounded article links → cache result.
- [ ] **POOR tier**: surface a "Retake Quiz" CTA and bias resources toward simpler content.
- [ ] **Points system**: +10/quiz pass at ADVANCED, +5 at AVERAGE, 0 at POOR (tune as you like). Unlock `isExclusive` resources at a points threshold.

> **Done when:** the same subtopic shows visibly different (and correctly difficulty-tagged) resources for an ADVANCED vs POOR student — **this is your core differentiator**, make sure it's airtight before moving on.

---

## Phase 4 — Teacher dashboard analytics (~1 day)

- [ ] Query `StudentProgress` + `QuizAttempt` joined by subject/chapter.
- [ ] Per-student score table, class average per subject, simple bar/line chart (Recharts).
- [ ] Teacher upload flow writes real files to Supabase Storage with `uploadedByTeacherId`.

> **Done when:** a teacher account with 2+ real students shows real, distinct progress data.

---

## Phase 5 — Polish & deploy (~1-2 days)

- [ ] Deploy to Vercel, connect Supabase prod env vars.
- [ ] Pick ONE subject + ONE syllabus PDF as your demo path — test it start to finish 5 times, fix every rough edge in that path specifically.
- [ ] Add loading skeletons + error toasts for every AI call (network failures will happen live in an interview — handle them gracefully).
- [ ] Write a README: architecture diagram (reuse from `SYSTEM_ARCHITECTURE.md`), setup instructions, and a "design decisions & tradeoffs" section — this section is what an FDE interviewer will actually read.
- [ ] Record a 90-second demo video as backup in case live demo has issues.

---

## Total estimate

**~8-11 days** of focused work for a solo builder. If you only have time for 3 phases, do **1, 2, and 3** in that order — those three alone take you from "mock prototype" to "real adaptive AI product," which is the core of the 9.5 story.
