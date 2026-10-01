# AI Tutor — Database Schema

Postgres via Supabase. Schema below is written as **Prisma** — copy into `schema.prisma` and run `npx prisma migrate dev`.

---

## Entity overview

```mermaid
erDiagram
    USER ||--o{ SUBJECT : owns
    USER ||--o{ QUIZ_ATTEMPT : takes
    USER ||--o{ STUDENT_PROGRESS : tracked_by
    USER ||--o{ RESOURCE : uploads

    SUBJECT ||--o{ CHAPTER : contains
    SUBJECT ||--o{ STUDENT_PROGRESS : tracked_by

    CHAPTER ||--o{ SUBTOPIC : contains
    CHAPTER ||--o| QUIZ : has

    SUBTOPIC ||--o{ RESOURCE : has

    QUIZ ||--o{ QUIZ_QUESTION : contains
    QUIZ ||--o{ QUIZ_ATTEMPT : recorded_as
```

---

## Prisma schema

```prisma
enum Role {
  STUDENT
  TEACHER
}

enum DifficultyTier {
  POOR
  AVERAGE
  ADVANCED
}

enum ResourceType {
  PDF
  VIDEO
  WEBSITE
  PPT
  PYQ
}

model User {
  id          String   @id @default(uuid())
  authId      String   @unique // Supabase auth user id
  role        Role
  name        String
  gender      String?
  age         Int?
  yearOfStudy String?  // e.g. "3rd Year"
  branch      String?  // e.g. "B.Tech CSE"
  collegeName String?
  collegeType String?  // govt / private / autonomous
  points      Int      @default(0)
  createdAt   DateTime @default(now())

  subjects        Subject[]        @relation("OwnedSubjects")
  quizAttempts    QuizAttempt[]
  progress        StudentProgress[]
  uploadedResources Resource[]     @relation("TeacherUploads")
}

model Subject {
  id        String   @id @default(uuid())
  name      String
  ownerId   String
  owner     User     @relation("OwnedSubjects", fields: [ownerId], references: [id])
  syllabusUrl String?  // original uploaded PDF in storage
  createdAt DateTime @default(now())

  chapters  Chapter[]
  progress  StudentProgress[]
}

model Chapter {
  id        String   @id @default(uuid())
  subjectId String
  subject   Subject  @relation(fields: [subjectId], references: [id])
  title     String
  orderIndex Int

  subtopics Subtopic[]
  quiz      Quiz?
}

model Subtopic {
  id        String   @id @default(uuid())
  chapterId String
  chapter   Chapter  @relation(fields: [chapterId], references: [id])
  title     String
  orderIndex Int
  completed Boolean  @default(false)

  resources Resource[]
}

model Resource {
  id          String       @id @default(uuid())
  subtopicId  String?
  subtopic    Subtopic?    @relation(fields: [subtopicId], references: [id])
  type        ResourceType
  title       String
  url         String
  difficultyTier DifficultyTier?  // null = applies to all tiers (e.g. teacher PPT)
  uploadedByTeacherId String?
  uploadedByTeacher   User?       @relation("TeacherUploads", fields: [uploadedByTeacherId], references: [id])
  isExclusive Boolean      @default(false) // unlocked via points
  createdAt   DateTime     @default(now())
}

model Quiz {
  id        String   @id @default(uuid())
  chapterId String   @unique
  chapter   Chapter  @relation(fields: [chapterId], references: [id])
  createdAt DateTime @default(now())

  questions QuizQuestion[]
  attempts  QuizAttempt[]
}

model QuizQuestion {
  id            String   @id @default(uuid())
  quizId        String
  quiz          Quiz     @relation(fields: [quizId], references: [id])
  questionText  String
  options       Json     // ["A", "B", "C", "D"]
  correctIndex  Int
  difficultyTier DifficultyTier @default(AVERAGE)
}

model QuizAttempt {
  id         String   @id @default(uuid())
  quizId     String
  quiz       Quiz     @relation(fields: [quizId], references: [id])
  userId     String
  user       User     @relation(fields: [userId], references: [id])
  score      Int      // 0-100
  tierResult DifficultyTier
  answers    Json     // student's submitted answers, for review
  createdAt  DateTime @default(now())
}

model StudentProgress {
  id           String   @id @default(uuid())
  userId       String
  user         User     @relation(fields: [userId], references: [id])
  subjectId    String
  subject      Subject  @relation(fields: [subjectId], references: [id])
  percentComplete Int   @default(0)
  currentTier  DifficultyTier @default(AVERAGE)
  updatedAt    DateTime @updatedAt

  @@unique([userId, subjectId])
}
```

---

## Key design notes

- **`QuizAttempt.answers` as JSON** — keeps schema simple for a portfolio project; if you want true normalization later, split into a `QuizAnswer` table. Not worth the complexity now.
- **`Resource.difficultyTier` nullable** — teacher-uploaded PPTs/PYQs apply to everyone; AI-curated video/PDF/website resources are tagged by tier.
- **`StudentProgress` is denormalized on purpose** — it's a read-optimized table for the dashboard pie charts so you're not aggregating `QuizAttempt` on every page load. Recompute it on every quiz submission.
- **Caching resources**: query `Resource` by `(subtopicId, difficultyTier)` before calling YouTube/Gemini again — this is what keeps your API costs and latency low, and it's a good thing to point to as a deliberate engineering decision.
