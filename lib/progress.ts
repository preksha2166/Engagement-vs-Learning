import { prisma } from "@/lib/prisma";

export async function computeSubjectPercentComplete(
  userId: string,
  subjectId: string,
): Promise<number> {
  const [total, completed] = await Promise.all([
    prisma.subtopic.count({ where: { chapter: { subjectId } } }),
    prisma.subtopicCompletion.count({
      where: { userId, subtopic: { chapter: { subjectId } } },
    }),
  ]);
  if (total === 0) return 0;
  return Math.round((completed / total) * 100);
}

export async function upsertSubjectProgress(
  userId: string,
  subjectId: string,
  percentComplete: number,
) {
  await prisma.studentProgress.upsert({
    where: { userId_subjectId: { userId, subjectId } },
    create: { userId, subjectId, percentComplete },
    update: { percentComplete },
  });
}
