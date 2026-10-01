import { z } from "zod";

/**
 * Zod schema for a single subtopic parsed from a syllabus.
 */
export const SubtopicSchema = z.object({
  title: z.string().min(1, "Subtopic title must not be empty"),
});

/**
 * Zod schema for a single chapter parsed from a syllabus.
 */
export const ChapterSchema = z.object({
  title: z.string().min(1, "Chapter title must not be empty"),
  subtopics: z.array(SubtopicSchema),
});

/**
 * Zod schema for the full Gemini syllabus-parse response.
 */
export const SyllabusParseResultSchema = z.object({
  chapters: z.array(ChapterSchema),
});

/** Inferred TypeScript types */
export type SubtopicParsed = z.infer<typeof SubtopicSchema>;
export type ChapterParsed = z.infer<typeof ChapterSchema>;
export type SyllabusParseResult = z.infer<typeof SyllabusParseResultSchema>;
