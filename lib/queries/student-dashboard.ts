import { createClient } from "@/lib/supabase/client";

export type StudentProfile = {
  name: string;
  branch: string | null;
  yearOfStudy: string | null;
  collegeName: string | null;
  points: number;
  currentTier: string | null;
};

export type SyllabusSubtopic = {
  id: string;
  code: string;
  title: string;
  completed: boolean;
  manual?: boolean;
};

export type SyllabusChapter = {
  id: string;
  title: string;
  subtopics: SyllabusSubtopic[];
  manual?: boolean;
};

export type DashboardSubject = {
  id: number;
  dbId?: string;
  name: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  syllabus: SyllabusChapter[];
};

export async function fetchStudentProfile(): Promise<StudentProfile> {
  const res = await fetch("/api/auth/me");
  if (!res.ok) {
    throw new Error("Failed to load profile.");
  }
  const data = await res.json();
  return {
    name: data.name ?? "Student",
    branch: data.branch ?? null,
    yearOfStudy: data.yearOfStudy ?? null,
    collegeName: data.collegeName ?? null,
    points: data.points ?? 0,
    currentTier: data.currentTier ?? null,
  };
}

export async function fetchDashboardSubjects(): Promise<DashboardSubject[]> {
  const supabase = createClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  if (!authUser) {
    return [];
  }

  const res = await fetch("/api/subjects");
  if (!res.ok) {
    throw new Error("Failed to load subjects.");
  }

  const data = await res.json();
  const dbSubjects = data.subjects as Array<{
    id: string;
    name: string;
    syllabusUrl: string | null;
    teacherName: string | null;
    chapters: Array<{
      id: string;
      title: string;
      orderIndex: number;
      subtopics: Array<{
        id: string;
        title: string;
        orderIndex: number;
        completed: boolean;
      }>;
    }>;
  }>;

  return dbSubjects.map((s, idx) => ({
    id: idx,
    dbId: s.id,
    name: s.name,
    fileName: s.teacherName ? `Class · ${s.teacherName}` : s.syllabusUrl ?? "",
    fileSize: 0,
    fileType: "application/pdf",
    syllabus: s.chapters.map((ch, chIdx) => ({
      id: ch.id,
      title: ch.title,
      subtopics: ch.subtopics.map((sub, subIdx) => ({
        id: sub.id,
        code: `${chIdx + 1}.${subIdx + 1}`,
        title: sub.title,
        completed: sub.completed,
      })),
    })),
  }));
}
