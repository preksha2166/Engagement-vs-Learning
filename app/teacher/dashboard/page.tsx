"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import {
  BarChart3,
  BookOpen,
  Check,
  Copy,
  FileText,
  Globe,
  Loader2,
  Lock,
  LogOut,
  TrendingDown,
  UploadCloud,
  Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Visibility = "public" | "private";

type TeacherResource = {
  id: string;
  subjectId: string;
  subjectLabel: string;
  studentSubjectName: string;
  subtopicCode: string;
  subtopicTitle: string;
  title: string;
  fileName: string;
  visibility: Visibility;
  createdAt: string;
};

const TEACHER_RESOURCES_KEY = "ai-tutor-teacher-resources";

// ─── Analytics types ──────────────────────────────────────────────────────────

type StudentRow = {
  name: string;
  subject: string;
  percentComplete: number;
  currentTier: "POOR" | "AVERAGE" | "ADVANCED";
  latestScore: number | null;
};

type SubjectAverage = {
  subject: string;
  averageScore: number;
};

type AnalyticsData = {
  students: StudentRow[];
  subjectAverages: SubjectAverage[];
};

const TIER_BADGE_STYLES: Record<string, string> = {
  ADVANCED: "border-emerald-500/80 bg-emerald-500/10 text-emerald-200",
  AVERAGE: "border-amber-500/80 bg-amber-500/10 text-amber-200",
  POOR: "border-rose-500/80 bg-rose-500/10 text-rose-200",
};

const BAR_COLORS = ["#4F46E5", "#38BDF8", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6"];

const SUBJECT_OPTIONS = [
  {
    id: "physics",
    label: "Physics 101",
    studentSubjectName: "Physics",
    subtopics: [
      { code: "1.1", title: "Introduction to motion" },
      { code: "1.2", title: "Kinematics practice set" },
      { code: "2.2", title: "Newton's laws of motion" },
    ],
  },
  {
    id: "dsa",
    label: "Data Structures",
    studentSubjectName: "Data Structures",
    subtopics: [
      { code: "1.1", title: "Arrays & complexity recap" },
      { code: "2.1", title: "Linked lists practice" },
    ],
  },
  {
    id: "calculus",
    label: "Calculus II",
    studentSubjectName: "Calculus",
    subtopics: [
      { code: "1.1", title: "Integration techniques drills" },
      { code: "2.3", title: "Series & convergence" },
    ],
  },
];

function loadResources(): TeacherResource[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(TEACHER_RESOURCES_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as TeacherResource[];
  } catch {
    return [];
  }
}

// Saved resources live in localStorage; this small store lets components read
// them with useSyncExternalStore (empty on the server, real data on the client).
const NO_RESOURCES: TeacherResource[] = [];
const resourceListeners = new Set<() => void>();
let resourcesCache: TeacherResource[] | null = null;

function subscribeResources(listener: () => void) {
  resourceListeners.add(listener);
  return () => {
    resourceListeners.delete(listener);
  };
}

function getResourcesSnapshot(): TeacherResource[] {
  resourcesCache ??= loadResources();
  return resourcesCache;
}

function getServerResourcesSnapshot(): TeacherResource[] {
  return NO_RESOURCES;
}

function updateResources(
  update: (prev: TeacherResource[]) => TeacherResource[],
) {
  resourcesCache = update(getResourcesSnapshot());
  persistResources(resourcesCache);
  resourceListeners.forEach((listener) => listener());
}

function persistResources(resources: TeacherResource[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TEACHER_RESOURCES_KEY, JSON.stringify(resources));
  } catch {
    // ignore
  }
}

// ─── Analytics skeleton ──────────────────────────────────────────────────────

function SkeletonRow() {
  return (
    <tr className="animate-pulse">
      {Array.from({ length: 5 }).map((_, i) => (
        <td key={i} className="px-3 py-2.5">
          <div className="h-3 rounded-full bg-slate-800" />
        </td>
      ))}
    </tr>
  );
}

function SkeletonChart() {
  return (
    <div className="flex h-[260px] items-end justify-center gap-4 px-8 pb-6 pt-4">
      {[60, 85, 45, 70, 55].map((h, i) => (
        <div
          key={i}
          className="w-12 animate-pulse rounded-t-lg bg-slate-800"
          style={{ height: `${h}%` }}
        />
      ))}
    </div>
  );
}

// ─── Custom tooltip for recharts ─────────────────────────────────────────────

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { value: number }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-700/80 bg-slate-900/95 px-3 py-2 shadow-lg">
      <p className="text-[11px] font-semibold text-softWhite">{label}</p>
      <p className="text-[11px] text-slate-300">
        Avg score: <span className="font-semibold text-indigoSoft">{payload[0].value}%</span>
      </p>
    </div>
  );
}

// ─── TeacherCourses component ────────────────────────────────────────────────

type TeacherCourse = {
  id: string;
  name: string;
  joinCode: string | null;
  chapterCount: number;
  studentCount: number;
};

function TeacherCourses() {
  const queryClient = useQueryClient();
  const [courseName, setCourseName] = useState("");
  const [syllabusFile, setSyllabusFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery<{ subjects: TeacherCourse[] }>({
    queryKey: ["teacher-subjects"],
    queryFn: async () => {
      const res = await fetch("/api/teacher/subjects");
      if (!res.ok) {
        throw new Error("Failed to fetch courses");
      }
      return res.json();
    },
  });

  const courses = data?.subjects ?? [];

  const handleCreateCourse = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!courseName.trim() || !syllabusFile || creating) return;

    setCreating(true);
    setCreateError(null);

    try {
      const formData = new FormData();
      formData.append("file", syllabusFile);
      formData.append("subjectName", courseName.trim());

      const res = await fetch("/api/parse-syllabus", {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errData.error ?? "Failed to create course.");
      }

      setCourseName("");
      setSyllabusFile(null);
      await queryClient.invalidateQueries({ queryKey: ["teacher-subjects"] });
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Failed to create course.",
      );
    } finally {
      setCreating(false);
    }
  };

  const handleCopyCode = async (course: TeacherCourse) => {
    if (!course.joinCode) return;
    try {
      await navigator.clipboard.writeText(course.joinCode);
      setCopiedId(course.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard unavailable — the code is still visible to copy by hand.
    }
  };

  return (
    <section className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.1fr)]">
      <div className="glass-panel rounded-2xl p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
              Your courses
            </p>
            <p className="text-sm text-softWhite">
              Share a course&apos;s join code so students can enroll.
            </p>
          </div>
          <div className="rounded-full bg-slate-900/80 px-3 py-1 text-[11px] text-slate-300">
            {courses.length} courses
          </div>
        </div>

        {isLoading && (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-indigoSoft" />
          </div>
        )}

        {isError && (
          <p className="py-10 text-center text-xs text-slate-400">
            Failed to load your courses. Please try again later.
          </p>
        )}

        {!isLoading && !isError && courses.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-xs text-slate-400">
            <BookOpen className="h-6 w-6 text-slate-600" />
            <p>No courses yet.</p>
            <p>Upload a syllabus to create one and get its join code.</p>
          </div>
        )}

        {courses.length > 0 && (
          <div className="space-y-3 text-xs text-slate-200">
            {courses.map((course) => (
              <div
                key={course.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-950/80 p-3.5 shadow-sm shadow-slate-950/60"
              >
                <div className="min-w-0 space-y-1">
                  <p className="truncate text-[11px] font-semibold text-softWhite">
                    {course.name}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {course.chapterCount} chapters • {course.studentCount}{" "}
                    {course.studentCount === 1 ? "student" : "students"}
                  </p>
                </div>
                {course.joinCode ? (
                  <button
                    type="button"
                    onClick={() => void handleCopyCode(course)}
                    title="Copy join code"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-indigoSoft/60 bg-indigoDeep/40 px-2.5 py-1.5 font-mono text-[12px] font-semibold tracking-widest text-softWhite transition hover:border-indigoSoft"
                  >
                    {course.joinCode}
                    {copiedId === course.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-slate-400" />
                    )}
                  </button>
                ) : (
                  <span className="shrink-0 text-[10px] text-slate-500">
                    No join code
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="glass-panel rounded-2xl p-4 sm:p-5">
        <div className="mb-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
            Create a course
          </p>
          <p className="text-sm text-softWhite">
            AI Tutor builds the chapters from your syllabus PDF.
          </p>
        </div>

        <form
          className="space-y-3 text-xs text-slate-200"
          onSubmit={handleCreateCourse}
        >
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-slate-200">
              Course name
            </span>
            <input
              type="text"
              value={courseName}
              onChange={(e) => setCourseName(e.target.value)}
              placeholder="e.g., Physics 101"
              className="w-full rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 text-[11px] text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-slate-200">
              Syllabus PDF
            </span>
            <div className="group relative flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-700/80 bg-slate-900/80 px-3 py-4 text-center">
              <input
                type="file"
                accept="application/pdf"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                onChange={(e) => setSyllabusFile(e.target.files?.[0] ?? null)}
              />
              <UploadCloud className="mb-1 h-4 w-4 text-indigoSoft" />
              <p className="text-[11px] text-slate-200">
                {syllabusFile?.name ?? "Drop a PDF here or click to browse"}
              </p>
            </div>
          </label>

          {createError && (
            <p className="text-[11px] text-rose-400">{createError}</p>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={!courseName.trim() || !syllabusFile || creating}
              className="btn-primary inline-flex items-center gap-2 px-4 py-1.5 text-[11px] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{creating ? "Parsing syllabus…" : "Create course"}</span>
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}

// ─── StudentAnalytics component ──────────────────────────────────────────────

function StudentAnalytics() {
  const { data, isLoading, isError } = useQuery<AnalyticsData>({
    queryKey: ["teacher-analytics"],
    queryFn: async () => {
      const res = await fetch("/api/teacher/analytics");
      if (!res.ok) {
        throw new Error("Failed to fetch analytics");
      }
      return res.json();
    },
  });

  const students = data?.students ?? [];
  const subjectAverages = data?.subjectAverages ?? [];

  return (
    <section className="space-y-4">
      {/* Section header */}
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigoDeep/90 text-indigoSoft shadow-md shadow-indigo-500/30">
          <BarChart3 className="h-5 w-5" />
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
            Student analytics
          </p>
          <p className="text-sm text-softWhite">
            Track progress and quiz performance across your courses.
          </p>
        </div>
      </div>

      {/* Student progress table */}
      <div className="glass-panel overflow-hidden rounded-2xl">
        <div className="border-b border-slate-700/60 px-4 py-3 sm:px-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
            Student progress
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-200">
            <thead>
              <tr className="border-b border-slate-800/80 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                <th className="px-4 py-2.5 sm:px-5">Student</th>
                <th className="px-3 py-2.5">Subject</th>
                <th className="px-3 py-2.5">% Complete</th>
                <th className="px-3 py-2.5">Tier</th>
                <th className="px-3 py-2.5">Last score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {isLoading && (
                <>
                  <SkeletonRow />
                  <SkeletonRow />
                  <SkeletonRow />
                  <SkeletonRow />
                </>
              )}

              {isError && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    Failed to load analytics. Please try again later.
                  </td>
                </tr>
              )}

              {!isLoading && !isError && students.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    No students yet. Students appear here once they join one of
                    your courses with its code.
                  </td>
                </tr>
              )}

              {!isLoading &&
                students.map((s, i) => (
                  <tr
                    key={`${s.name}-${s.subject}-${i}`}
                    className="transition-colors hover:bg-slate-800/40"
                  >
                    <td className="whitespace-nowrap px-4 py-2.5 font-medium text-softWhite sm:px-5">
                      {s.name}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-300">
                      {s.subject}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full rounded-full bg-indigoSoft transition-all"
                            style={{ width: `${s.percentComplete}%` }}
                          />
                        </div>
                        <span className="text-[10px] tabular-nums text-slate-400">
                          {s.percentComplete}%
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          TIER_BADGE_STYLES[s.currentTier] ??
                          "border-slate-600 text-slate-300"
                        }`}
                      >
                        {s.currentTier}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-300">
                      {s.latestScore !== null ? `${s.latestScore}%` : "—"}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Subject averages bar chart */}
      <div className="glass-panel rounded-2xl p-4 sm:p-5">
        <div className="mb-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
            Average quiz score by subject
          </p>
          <p className="text-sm text-softWhite">
            How students are performing across your courses.
          </p>
        </div>

        {isLoading && <SkeletonChart />}

        {isError && (
          <div className="flex h-[260px] items-center justify-center text-xs text-slate-400">
            Failed to load chart data.
          </div>
        )}

        {!isLoading && !isError && subjectAverages.length === 0 && (
          <div className="flex h-[260px] items-center justify-center text-xs text-slate-400">
            No quiz data to chart yet.
          </div>
        )}

        {!isLoading && !isError && subjectAverages.length > 0 && (
          <ResponsiveContainer width="100%" height={260}>
            <BarChart
              data={subjectAverages}
              margin={{ top: 8, right: 16, bottom: 4, left: 0 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="#1e293b"
                vertical={false}
              />
              <XAxis
                dataKey="subject"
                tick={{ fill: "#94a3b8", fontSize: 11 }}
                axisLine={{ stroke: "#334155" }}
                tickLine={false}
              />
              <YAxis
                domain={[0, 100]}
                tick={{ fill: "#94a3b8", fontSize: 11 }}
                axisLine={{ stroke: "#334155" }}
                tickLine={false}
                tickFormatter={(v: number) => `${v}%`}
              />
              <Tooltip
                content={<ChartTooltip />}
                cursor={{ fill: "rgba(79, 70, 229, 0.08)" }}
              />
              <Bar dataKey="averageScore" radius={[6, 6, 0, 0]} maxBarSize={56}>
                {subjectAverages.map((_, idx) => (
                  <Cell
                    key={idx}
                    fill={BAR_COLORS[idx % BAR_COLORS.length]}
                    fillOpacity={0.85}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}


export default function TeacherDashboardPage() {
  const resources = useSyncExternalStore(
    subscribeResources,
    getResourcesSnapshot,
    getServerResourcesSnapshot,
  );
  const setResources = updateResources;
  const [selectedSubjectId, setSelectedSubjectId] = useState("physics");
  const [selectedSubtopicCode, setSelectedSubtopicCode] = useState("1.1");
  const [newTitle, setNewTitle] = useState("");
  const [newFileName, setNewFileName] = useState("");
  const [uploadingFromInsight, setUploadingFromInsight] = useState(false);

  const selectedSubject = useMemo(
    () => SUBJECT_OPTIONS.find((s) => s.id === selectedSubjectId) ?? SUBJECT_OPTIONS[0],
    [selectedSubjectId],
  );

  const selectedSubtopic = useMemo(
    () =>
      selectedSubject.subtopics.find((t) => t.code === selectedSubtopicCode) ??
      selectedSubject.subtopics[0],
    [selectedSubject, selectedSubtopicCode],
  );

  const handleToggleVisibility = (id: string) => {
    setResources((prev) =>
      prev.map((res) =>
        res.id === id
          ? {
              ...res,
              visibility: res.visibility === "public" ? "private" : "public",
            }
          : res,
      ),
    );
  };

  const handleUploadFromInsights = () => {
    setSelectedSubjectId("physics");
    setSelectedSubtopicCode("2.2");
    setUploadingFromInsight(true);
    const uploadSection = document.getElementById("teacher-upload-section");
    if (uploadSection) {
      uploadSection.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleCreateResource = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedSubject || !selectedSubtopic || !newTitle.trim()) return;

    const id = `${Date.now()}`;
    const resource: TeacherResource = {
      id,
      subjectId: selectedSubject.id,
      subjectLabel: selectedSubject.label,
      studentSubjectName: selectedSubject.studentSubjectName,
      subtopicCode: selectedSubtopic.code,
      subtopicTitle: selectedSubtopic.title,
      title: newTitle.trim(),
      fileName: newFileName || "resource.pdf",
      visibility: "public",
      createdAt: new Date().toISOString(),
    };

    setResources((prev) => [resource, ...prev]);
    setNewTitle("");
    setNewFileName("");
    setUploadingFromInsight(false);
  };

  const router = useRouter();

  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/auth/login");
  };

  return (
    <div className="flex flex-1 flex-col gap-5 pb-10">
      <div className="mx-auto flex w-full max-w-6xl gap-5">
        <aside className="hidden w-60 flex-shrink-0 flex-col rounded-2xl bg-slate-950/95 p-4 shadow-lg shadow-slate-950/60 ring-1 ring-slate-900/80 lg:flex">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigoDeep/90 text-softWhite shadow-md shadow-indigo-500/50">
              <Users className="h-5 w-5" />
            </div>
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-softWhite">
                Educator&apos;s Portal
              </p>
              <p className="text-[11px] text-slate-400">
                AI-enhanced insight for your classes.
              </p>
            </div>
          </div>

          <div className="space-y-3 text-xs text-slate-300">
            <div className="rounded-xl border border-slate-800/80 bg-slate-900/80 p-3">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                Teaching summary
              </p>
              <p>3 active courses • 92 enrolled students</p>
            </div>
            <div className="rounded-xl border border-slate-800/80 bg-slate-900/80 p-3">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                Knowledge impact
              </p>
              <p>Your resources power both live classes and self-paced study.</p>
            </div>
          </div>
        </aside>

        <main className="flex-1 space-y-5">
          <header className="flex items-start justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigoSoft">
                Teacher dashboard
              </p>
              <h1 className="text-2xl font-semibold tracking-tight text-softWhite sm:text-3xl">
                Educator&apos;s portal
              </h1>
              <p className="max-w-3xl text-sm text-slate-300">
                Monitor class performance, curate targeted resources, and surface
                high-impact materials directly inside your students&apos; AI Tutor
                dashboards.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/60 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-rose-500/50 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign out</span>
            </button>
          </header>

          {/* Courses + join codes */}
          <TeacherCourses />

          {/* Class insights */}
          <section className="glass-panel rounded-2xl p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                  Class insights
                </p>
                <p className="text-sm text-softWhite">
                  Where are students struggling right now?
                </p>
              </div>
            </div>
            <div className="flex gap-3 overflow-x-auto pb-1">
              <div className="min-w-[260px] flex-1 rounded-2xl border border-slate-800/80 bg-slate-950/80 p-3.5 text-xs text-slate-200 shadow-sm shadow-slate-950/60">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold text-softWhite">
                      Physics 101
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Topic 1.2 • Newton&apos;s Laws
                    </p>
                  </div>
                  <div className="flex items-center gap-1 rounded-full bg-rose-900/40 px-2 py-1 text-[10px] font-semibold text-rose-200">
                    <TrendingDown className="h-3 w-3" />
                    <span>70% struggling</span>
                  </div>
                </div>
                <p className="mb-3 text-[11px] text-slate-300">
                  Many students are missing key conceptual steps when applying
                  Newton&apos;s Second Law in word problems.
                </p>
                <button
                  type="button"
                  onClick={handleUploadFromInsights}
                  className="btn-primary inline-flex items-center gap-2 px-3 py-1.5 text-[11px]"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>Upload targeted practice PDF for 1.2</span>
                </button>
              </div>

              <div className="min-w-[230px] flex-1 rounded-2xl border border-slate-800/80 bg-slate-950/80 p-3.5 text-xs text-slate-200 shadow-sm shadow-slate-950/60">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold text-softWhite">
                      Data Structures
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Topic 2.1 • Linked Lists
                    </p>
                  </div>
                  <div className="flex items-center gap-1 rounded-full bg-amber-900/40 px-2 py-1 text-[10px] font-semibold text-amber-200">
                    <TrendingDown className="h-3 w-3" />
                    <span>45% uncertain</span>
                  </div>
                </div>
                <p className="mb-3 text-[11px] text-slate-300">
                  Students hesitate when converting diagrams into pointer-based
                  pseudocode.
                </p>
                <button
                  type="button"
                  className="btn-secondary inline-flex items-center gap-2 px-3 py-1.5 text-[11px]"
                >
                  <span>Draft walkthrough example set</span>
                </button>
              </div>
            </div>
          </section>

          {/* Resource manager + upload */}
          <section className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.1fr)]">
            <div className="glass-panel rounded-2xl p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                    Your uploaded notes
                  </p>
                  <p className="text-sm text-softWhite">
                    Manage visibility across classes.
                  </p>
                </div>
                <div className="rounded-full bg-slate-900/80 px-3 py-1 text-[11px] text-slate-300">
                  {resources.length} resources
                </div>
              </div>

              {resources.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-xs text-slate-400">
                  <FileText className="h-6 w-6 text-slate-600" />
                  <p>No resources uploaded yet.</p>
                  <p>
                    Start by uploading a PDF and tagging it to a sub-topic; AI
                    Tutor will surface it for students in the Notes tab.
                  </p>
                </div>
              ) : (
                <div className="space-y-3 text-xs text-slate-200">
                  {resources.map((res) => (
                    <div
                      key={res.id}
                      className="flex items-start justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-950/80 p-3.5 shadow-sm shadow-slate-950/60"
                    >
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold text-softWhite">
                          {res.title}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {res.subjectLabel} • Sub-topic {res.subtopicCode} ·{" "}
                          {res.subtopicTitle}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {res.fileName}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleVisibility(res.id)}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium ${
                            res.visibility === "public"
                              ? "border-emerald-500/80 bg-emerald-500/10 text-emerald-200"
                              : "border-slate-700/80 bg-slate-900/80 text-slate-300"
                          }`}
                        >
                          {res.visibility === "public" ? (
                            <>
                              <Globe className="h-3.5 w-3.5" />
                              <span>Public</span>
                            </>
                          ) : (
                            <>
                              <Lock className="h-3.5 w-3.5" />
                              <span>Private / Student ID</span>
                            </>
                          )}
                        </button>
                        <p className="text-[10px] text-slate-500">
                          Linked to student Notes tab for matching subject /
                          sub-topic.
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-4 rounded-2xl border border-slate-800/80 bg-slate-950/80 p-3 text-xs text-slate-300">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                  Points & rating
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <div>
                    <p className="text-sm font-semibold text-softWhite">
                      1,200 Knowledge Points
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Earn more by publishing clear, high-usage resources.
                    </p>
                  </div>
                  <div className="ml-auto flex items-center gap-1 rounded-full bg-slate-900/90 px-3 py-1 text-[11px]">
                    <span className="font-semibold text-softWhite">4.8</span>
                    <span className="text-amber-300">★</span>
                    <span className="text-slate-400">/ 5 rating</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Upload flow */}
            <div
              id="teacher-upload-section"
              className="glass-panel rounded-2xl p-4 sm:p-5"
            >
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                    Upload new resource
                  </p>
                  <p className="text-sm text-softWhite">
                    Tag notes directly to syllabus nodes.
                  </p>
                </div>
                {uploadingFromInsight && (
                  <span className="rounded-full bg-indigoSoft/20 px-3 py-1 text-[11px] font-medium text-indigoSoft">
                    Prefilled from class insight
                  </span>
                )}
              </div>

              <form
                className="space-y-3 text-xs text-slate-200"
                onSubmit={handleCreateResource}
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-slate-200">
                      Subject
                    </span>
                    <select
                      value={selectedSubjectId}
                      onChange={(e) => setSelectedSubjectId(e.target.value)}
                      className="w-full rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 text-[11px] text-softWhite focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                    >
                      {SUBJECT_OPTIONS.map((subject) => (
                        <option key={subject.id} value={subject.id}>
                          {subject.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-slate-200">
                      Chapter / Sub-topic
                    </span>
                    <select
                      value={selectedSubtopicCode}
                      onChange={(e) => setSelectedSubtopicCode(e.target.value)}
                      className="w-full rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 text-[11px] text-softWhite focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                    >
                      {selectedSubject.subtopics.map((sub) => (
                        <option key={sub.code} value={sub.code}>
                          {sub.code} · {sub.title}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-200">
                    Resource title
                  </span>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g., Newton's Laws targeted drill set"
                    className="w-full rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 text-[11px] text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-200">
                    Attach PDF
                  </span>
                  <div className="group relative flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-700/80 bg-slate-900/80 px-3 py-4 text-center">
                    <input
                      type="file"
                      accept="application/pdf"
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setNewFileName(file.name);
                        }
                      }}
                    />
                    <UploadCloud className="mb-1 h-4 w-4 text-indigoSoft" />
                    <p className="text-[11px] text-slate-200">
                      {newFileName || "Drop a PDF here or click to browse"}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Students will see this file in their Notes tab when
                      viewing the matching sub-topic.
                    </p>
                  </div>
                </label>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <p className="text-[11px] text-slate-400">
                    Public resources are discoverable in the student dashboard
                    for matching subjects and syllabus nodes.
                  </p>
                  <button
                    type="submit"
                    disabled={!newTitle.trim()}
                    className="btn-primary inline-flex items-center gap-2 px-4 py-1.5 text-[11px] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span>Save &amp; publish</span>
                  </button>
                </div>
              </form>
            </div>
          </section>

          {/* Student analytics */}
          <StudentAnalytics />
        </main>
      </div>
    </div>
  );
}

