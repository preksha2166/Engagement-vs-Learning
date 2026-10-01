import { randomInt } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * A user can use a subject if they own it (a student's own syllabus or a
 * teacher's course) or are enrolled in it via the course's join code.
 */
export async function canAccessSubject(
  userId: string,
  subject: { id: string; ownerId: string },
): Promise<boolean> {
  if (subject.ownerId === userId) return true;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_subjectId: { userId, subjectId: subject.id } },
    select: { id: true },
  });
  return enrollment !== null;
}

// No 0/O or 1/I/L, so codes are easy to read aloud and type.
const JOIN_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const JOIN_CODE_LENGTH = 6;

export function generateJoinCode(): string {
  let code = "";
  for (let i = 0; i < JOIN_CODE_LENGTH; i++) {
    code += JOIN_CODE_ALPHABET[randomInt(JOIN_CODE_ALPHABET.length)];
  }
  return code;
}

export function normalizeJoinCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]/g, "");
}
