# AI Tutor — Technical Stack

Each choice below is picked for **"simple, real, defensible in an interview"** — not maximal sophistication.

---

## Frontend

| Tool | Use | Why |
|------|-----|-----|
| **Next.js 16 (App Router)** | Framework | You already have it; full-stack in one repo, easy Vercel deploy |
| **TypeScript** | Type safety | Non-negotiable for an AI-engineer portfolio piece — untyped JS reads as unfinished |
| **React 19** | UI | Already in place |
| **Tailwind CSS** | Styling | Already in place |
| **Framer Motion** | Animation | Already in place, keep the polish you have |
| **Zod** | Runtime validation | Validates every Gemini JSON response and every form input before it touches the DB |
| **React Query (TanStack Query)** | Server state/caching | Replaces ad-hoc `useEffect` fetching; handles loading/error states for AI calls cleanly |

---

## Backend

| Tool | Use | Why |
|------|-----|-----|
| **Next.js API Routes (Route Handlers)** | Backend logic | No separate backend service needed — keeps deployment to one Vercel project |
| **Prisma** | ORM | Type-safe DB access, auto-generates types from schema, easy migrations |
| **pdf-parse (or unpdf)** | PDF text extraction | Lightweight, server-side, no external API cost |

---

## AI / External APIs

| Tool | Use | Why |
|------|-----|-----|
| **Gemini API (gemini-2.0-flash or current flash model)** | Syllabus parsing, quiz generation, tutor chat | Fast + cheap enough for a portfolio project; use structured output / JSON mode, not free text |
| **YouTube Data API v3** | Real video resources | Free tier (10k units/day) is enough for a demo; returns real, verifiable videos — no scraping needed |
| **Gemini with Google Search grounding (optional)** | Article/website links | Avoids building your own web scraper/ranker |

---

## Auth

| Tool | Use | Why |
|------|-----|-----|
| **Supabase Auth (or Clerk)** | Student/teacher login, roles | Real multi-user auth in under a day of work; Supabase Auth pairs naturally with Supabase Postgres + Storage |

---

## Database & Storage

> See `DATABASE_SCHEMA.md` for full schema.

| Tool | Use | Why |
|------|-----|-----|
| **Supabase (Postgres)** | Primary database | Managed Postgres, generous free tier, built-in auth + storage in one place — minimizes infra you have to explain/maintain |
| **Supabase Storage** | PDF/PPT file storage | S3-compatible, integrates with Supabase Auth row-level security |

---

## Deployment & Ops

| Tool | Use | Why |
|------|-----|-----|
| **Vercel** | Hosting | Native Next.js support, free tier, instant preview deploys |
| **Vercel Env Vars** | Secrets (Gemini key, YouTube key, DB URL) | Never commit keys |
| **Sentry (optional, nice-to-have)** | Error tracking | Shows production-mindedness if you have time |

---

## Explicitly NOT using (and why — be ready to say this in interviews)

- **Custom ranking/recommendation model** — no engagement data exists yet to train one; would be fake sophistication.
- **Web scraping for "best PDF on the internet"** — fragile, legally murky, low signal-to-effort ratio for a demo.
- **Microservices** — unnecessary complexity for a single-developer portfolio project; monolith-on-Vercel is the correct scale.
- **Kubernetes/Docker orchestration** — not needed at this scale; would read as resume-padding rather than engineering judgment.
