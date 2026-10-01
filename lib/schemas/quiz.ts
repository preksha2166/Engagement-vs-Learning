import { z } from "zod";

/**
 * The DifficultyTier values matching the Prisma enum.
 */
const DifficultyTierEnum = z.enum(["POOR", "AVERAGE", "ADVANCED"]);

/**
 * Zod schema for a single quiz question from Gemini.
 */
export const QuizQuestionSchema = z.object({
  questionText: z.string().min(1, "Question text must not be empty"),
  options: z
    .array(z.string())
    .length(4, "Each question must have exactly 4 options"),
  correctIndex: z
    .number()
    .int()
    .min(0)
    .max(3, "correctIndex must be 0–3"),
  difficultyTier: DifficultyTierEnum,
});

/**
 * Zod schema for the full Gemini quiz-generation response.
 */
export const QuizGenerationResultSchema = z.object({
  questions: z
    .array(QuizQuestionSchema)
    .length(5, "Quiz must contain exactly 5 questions"),
});

/** Inferred TypeScript types */
export type QuizQuestionParsed = z.infer<typeof QuizQuestionSchema>;
export type QuizGenerationResult = z.infer<typeof QuizGenerationResultSchema>;
