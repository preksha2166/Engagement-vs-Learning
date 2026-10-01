"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Loader2, LogOut, MessageCircle, PlayCircle, Sparkles, Trash2, Trophy, User } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { SmartQuizModal, type QuizResult } from "@/components/SmartQuizModal";
import { JoinClassForm } from "@/components/JoinClassForm";
import {
  fetchDashboardSubjects,
  fetchStudentProfile,
  type DashboardSubject,
  type SyllabusChapter,
  type SyllabusSubtopic,
} from "@/lib/queries/student-dashboard";
import {
  invalidateStudentDashboard,
  studentQueryKeys,
} from "@/lib/queries/student-keys";

type TeacherResource = {
  id: string;
  subjectId: string;
  subjectLabel: string;
  studentSubjectName: string;
  subtopicCode: string;
  subtopicTitle: string;
  title: string;
  fileName: string;
  visibility: "public" | "private";
  createdAt: string;
};

type ActiveSubtopicRef = {
  subjectId: number;
  chapterId: string;
  subtopicId: string;
};

type LearningTab = "Videos" | "Notes" | "Practice";

function computeProgress(syllabus: SyllabusChapter[]): number {  const allSubtopics = syllabus.flatMap((c) => c.subtopics);
  const total = allSubtopics.length;
  if (total === 0) return 0;
  const completed = allSubtopics.filter((s) => s.completed).length;
  return Math.round((completed / total) * 100);
}

function isChapterComplete(chapter: SyllabusChapter): boolean {
  return (
    chapter.subtopics.length > 0 &&
    chapter.subtopics.every((s) => s.completed)
  );
}
function SubjectProgressCircle({ percentage }: { percentage: number }) {
  const radius = 14;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percentage));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <svg
      className="h-8 w-8 text-slate-600"
      viewBox="0 0 40 40"
      aria-hidden="true"
    >
      <circle
        className="text-slate-700"
        stroke="currentColor"
        strokeWidth="3"
        fill="transparent"
        r={radius}
        cx="20"
        cy="20"
      />
      <circle
        className={clamped > 0 ? "text-accentEmerald" : "text-indigoSoft"}
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        fill="transparent"
        r={radius}
        cx="20"
        cy="20"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        style={{
          transform: "rotate(-90deg)",
          transformOrigin: "50% 50%",
          transition: "stroke-dashoffset 0.4s ease-out",
        }}
      />
      <text
        x="50%"
        y="50%"
        dominantBaseline="central"
        textAnchor="middle"
        className="text-[9px] font-semibold fill-softWhite"
      >
        {clamped}%
      </text>
    </svg>
  );
}

export default function StudentDashboardPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [subjects, setSubjects] = useState<DashboardSubject[]>([]);
  const [isHydrated, setIsHydrated] = useState(false);
  const [hasInitializedSelection, setHasInitializedSelection] = useState(false);
  const [activeSubjectId, setActiveSubjectId] = useState<number | null>(null);
  const [activeSubtopicRef, setActiveSubtopicRef] =
    useState<ActiveSubtopicRef | null>(null);
  const [activeTab, setActiveTab] = useState<LearningTab>("Videos");
  const [aiChatOpen, setAiChatOpen] = useState(false);
  const [quizOpen, setQuizOpen] = useState(false);
  const [markingDone, setMarkingDone] = useState(false);
  const [aiMessage, setAiMessage] = useState("");  const [aiReply, setAiReply] = useState<string | null>(null);
  const [aiIsSending, setAiIsSending] = useState(false);
  const [teacherResources, setTeacherResources] = useState<TeacherResource[]>(
    [],
  );
  const [editMode, setEditMode] = useState(false);

  const { data: userProfile = null } = useQuery({
    queryKey: studentQueryKeys.profile(),
    queryFn: fetchStudentProfile,
    enabled: isHydrated,
    staleTime: 0,
  });

  const { data: subjectsFromApi } = useQuery({
    queryKey: studentQueryKeys.subjects(),
    queryFn: fetchDashboardSubjects,
    enabled: isHydrated,
    staleTime: 0,
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsHydrated(true);
  }, []);

  useEffect(() => {
    if (subjectsFromApi) {
      setSubjects(subjectsFromApi);
    }
  }, [subjectsFromApi]);

  useEffect(() => {
    if (!subjects.length || hasInitializedSelection) return;

    const first = subjects[0];
    setActiveSubjectId(first.id);
    const firstChapter = first.syllabus[0];
    const firstSubtopic = firstChapter?.subtopics[0];
    if (firstChapter && firstSubtopic) {
      setActiveSubtopicRef({
        subjectId: first.id,
        chapterId: firstChapter.id,
        subtopicId: firstSubtopic.id,
      });
    }
    setHasInitializedSelection(true);
  }, [subjects, hasInitializedSelection]);


  if (!isHydrated) {
    return null;
  }

  const activeSubject =
    subjects.find((s) => s.id === activeSubjectId) ?? subjects[0] ?? null;

  const progressBySubjectId = new Map<number, number>();
  for (const subject of subjects) {
    progressBySubjectId.set(subject.id, computeProgress(subject.syllabus));
  }

  const currentSubtopicDetails = (() => {
    if (!activeSubtopicRef) return null;
    const subj = subjects.find((s) => s.id === activeSubtopicRef.subjectId);
    if (!subj) return null;
    const chapter = subj.syllabus.find((c) => c.id === activeSubtopicRef.chapterId);
    if (!chapter) return null;
    const subtopic = chapter.subtopics.find(
      (t) => t.id === activeSubtopicRef.subtopicId,
    );
    if (!subtopic) return null;
    return { subject: subj, chapter, subtopic };
  })();

  const handleSubtopicSelect = (
    subjectId: number,
    chapterId: string,
    subtopicId: string,
  ) => {
    const subject = subjects.find((s) => s.id === subjectId);
    if (subject?.dbId) {
      router.push(
        `/student/subject/${subject.dbId}/chapter/${chapterId}/subtopic/${subtopicId}`,
      );
      return;
    }
    setActiveSubjectId(subjectId);
    setActiveSubtopicRef({ subjectId, chapterId, subtopicId });
    setActiveTab("Videos");
  };

  const handleMarkAsDone = async () => {
    if (!activeSubtopicRef || markingDone || isCurrentSubtopicCompleted) return;

    setMarkingDone(true);

    try {
      const res = await fetch(
        `/api/subtopic/${encodeURIComponent(activeSubtopicRef.subtopicId)}/complete`,
        { method: "PATCH" },
      );

      if (!res.ok) return;

      const data = (await res.json()) as { completed?: boolean };
      if (data.completed !== true) return;

      await invalidateStudentDashboard(queryClient);
    } catch {
      /* ignore */
    } finally {
      setMarkingDone(false);
    }
  };

  const isCurrentSubtopicCompleted = currentSubtopicDetails?.subtopic.completed;

  const handleQuizComplete = (_result: QuizResult) => {
    setQuizOpen(false);
    void invalidateStudentDashboard(queryClient);
  };

  const currentSubtopicLevel = userProfile?.currentTier
    ? {
        level:
          userProfile.currentTier === "ADVANCED"
            ? "Intelligent"
            : userProfile.currentTier === "POOR"
              ? "Beginner"
              : "Medium",
      }
    : null;

  const matchingTeacherResources =
    currentSubtopicDetails && teacherResources.length > 0
      ? teacherResources.filter(
          (res) =>
            res.visibility === "public" &&
            res.studentSubjectName.toLowerCase() ===
              currentSubtopicDetails.subject.name.toLowerCase() &&
            res.subtopicCode === currentSubtopicDetails.subtopic.code,
        )
      : [];

  const currentChapterComplete =
    currentSubtopicDetails &&
    isChapterComplete(currentSubtopicDetails.chapter);
  const handleChapterTitleChange = (
    subjectId: number,
    chapterId: string,
    newTitle: string,
  ) => {
    setSubjects((prev) =>
      prev.map((subject) => {
        if (subject.id !== subjectId) return subject;
        const updatedSyllabus = subject.syllabus.map((chapter) =>
          chapter.id === chapterId
            ? { ...chapter, title: newTitle, manual: true }
            : chapter,
        );
        return { ...subject, syllabus: updatedSyllabus };
      }),
    );
  };

  const handleSubtopicTitleChange = (
    subjectId: number,
    chapterId: string,
    subtopicId: string,
    newTitle: string,
  ) => {
    setSubjects((prev) =>
      prev.map((subject) => {
        if (subject.id !== subjectId) return subject;
        const updatedSyllabus = subject.syllabus.map((chapter) => {
          if (chapter.id !== chapterId) return chapter;
          return {
            ...chapter,
            subtopics: chapter.subtopics.map((subtopic) =>
              subtopic.id === subtopicId
                ? { ...subtopic, title: newTitle, manual: true }
                : subtopic,
            ),
          };
        });
        return { ...subject, syllabus: updatedSyllabus };
      }),
    );
  };

  const handleDeleteChapter = (subjectId: number, chapterId: string) => {
    setSubjects((prev) =>
      prev.map((subject) => {
        if (subject.id !== subjectId) return subject;
        const updatedSyllabus = subject.syllabus.filter(
          (chapter) => chapter.id !== chapterId,
        );
        return { ...subject, syllabus: updatedSyllabus };
      }),
    );
  };

  const handleAddChapter = (subjectId: number) => {
    setSubjects((prev) =>
      prev.map((subject) => {
        if (subject.id !== subjectId) return subject;
        const chapterIndex = subject.syllabus.length;
        const chapterNumber = chapterIndex + 1;
        const newChapterId = `ch${chapterNumber}-${Date.now()}`;
        const newSubtopicCode = `${chapterNumber}.1`;
        const newSubtopic: SyllabusSubtopic = {
          id: `${newChapterId}-1`,
          code: newSubtopicCode,
          title: "New sub-topic",
          completed: false,
          manual: true,
        };
        const newChapter: SyllabusChapter = {
          id: newChapterId,
          title: `New Chapter ${chapterNumber}`,
          subtopics: [newSubtopic],
          manual: true,
        };
        return { ...subject, syllabus: [...subject.syllabus, newChapter] };
      }),
    );
  };

  const handleAddSubtopic = (subjectId: number, chapterId: string) => {
    setSubjects((prev) =>
      prev.map((subject) => {
        if (subject.id !== subjectId) return subject;
        const chapterIndex = subject.syllabus.findIndex(
          (chapter) => chapter.id === chapterId,
        );
        if (chapterIndex === -1) return subject;
        const chapterNumber = chapterIndex + 1;
        const updatedSyllabus = subject.syllabus.map((chapter) => {
          if (chapter.id !== chapterId) return chapter;
          const subIndex = chapter.subtopics.length + 1;
          const newSubtopic: SyllabusSubtopic = {
            id: `${chapter.id}-${subIndex}`,
            code: `${chapterNumber}.${subIndex}`,
            title: "New sub-topic",
            completed: false,
            manual: true,
          };
          return {
            ...chapter,
            subtopics: [...chapter.subtopics, newSubtopic],
          };
        });
        return { ...subject, syllabus: updatedSyllabus };
      }),
    );
  };



  const handleSendAiMessage = async () => {
    if (!currentSubtopicDetails || !aiMessage.trim()) return;
    if (aiIsSending) return;
    if (!activeSubject?.dbId) return;

    setAiIsSending(true);

    try {
      const res = await fetch("/api/tutor-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId: activeSubject.dbId,
          message: aiMessage.trim(),
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        setAiReply(errData?.error ?? "Unable to reach the AI tutor.");
        return;
      }

      // Read the streaming text response
      const reader = res.body?.getReader();
      if (!reader) {
        setAiReply("No response body from tutor.");
        return;
      }

      const decoder = new TextDecoder();
      let fullReply = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        fullReply += decoder.decode(value, { stream: true });
        setAiReply(fullReply);
      }
    } catch {
      setAiReply(
        "Unable to reach the AI tutor. Please try again.",
      );
    } finally {
      setAiIsSending(false);
      setAiMessage("");
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-5 pb-10">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigoSoft">
              Student dashboard
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-softWhite sm:text-3xl">
              Learning command center
            </h1>
            <p className="max-w-3xl text-sm text-slate-300">
              Jump between subjects, explore your syllabus tree, and launch
              resources or AI support for each topic. Progress updates as you mark
              sub-topics complete.
            </p>
          </div>

          {/* Profile card */}
          {userProfile && (
            <div className="glass-panel hidden shrink-0 rounded-2xl p-3.5 sm:block" style={{ minWidth: 220 }}>
              <div className="mb-2 flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-indigoSoft/20">
                  <User className="h-4.5 w-4.5 text-indigoSoft" />
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-semibold text-softWhite truncate max-w-[140px]">
                    {userProfile.name}
                  </span>
                  <span className="text-[10px] text-slate-400 truncate max-w-[140px]">
                    {[userProfile.branch, userProfile.yearOfStudy].filter(Boolean).join(' · ') || 'Student'}
                  </span>
                </div>
              </div>
              {userProfile.collegeName && (
                <p className="mb-2 text-[10px] text-slate-400 truncate">
                  {userProfile.collegeName}
                </p>
              )}
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold text-amber-300">
                  <Trophy className="h-3 w-3" />
                  <span>{userProfile.points} pts</span>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                  userProfile.currentTier === 'ADVANCED'
                    ? 'bg-emerald-500/10 text-emerald-300'
                    : userProfile.currentTier === 'AVERAGE'
                      ? 'bg-amber-500/10 text-amber-300'
                      : 'bg-rose-500/10 text-rose-300'
                }`}>
                  {userProfile.currentTier ?? 'POOR'}
                </span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const supabase = createClient();
                  await supabase.auth.signOut();
                  router.push('/auth/login');
                }}
                className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/60 px-3 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-rose-500/50 hover:text-rose-300"
              >
                <LogOut className="h-3 w-3" />
                <span>Sign out</span>
              </button>
            </div>
          )}
        </div>

        {subjects.length === 0 ? (
          <div className="glass-panel flex flex-col items-center justify-center gap-3 rounded-2xl p-8 text-center">
            <FileText className="h-8 w-8 text-slate-500" />
            <p className="text-sm text-slate-300">
              No subjects found for this session.
            </p>
            <p className="text-xs text-slate-500">
              Go back to setup to upload your syllabi, or join your
              teacher&apos;s class with a code.
            </p>
            <div className="mt-2 w-full max-w-xs text-left">
              <JoinClassForm />
            </div>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1.6fr)_minmax(0,1.2fr)]">
            {/* Subject sidebar */}
            <aside className="glass-panel h-full rounded-2xl p-3 sm:p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                  Subjects
                </p>
                <span className="rounded-full bg-slate-900/80 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                  {subjects.length} active
                </span>
              </div>

              <div
                className="mt-3 flex flex-col gap-2 overflow-y-auto pr-1"
                style={{ maxHeight: "calc(100vh - 230px)" }}
              >
                {subjects.map((subject) => {
                  const isActive = activeSubject?.id === subject.id;
                  const progress = progressBySubjectId.get(subject.id) ?? 0;
                  return (
                    <button
                      key={subject.id}
                      type="button"
                      onClick={() => setActiveSubjectId(subject.id)}
                      className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                        isActive
                          ? "border-indigoSoft/90 bg-indigoDeep/50 shadow-[0_0_24px_rgba(79,70,229,0.6)]"
                          : "border-slate-800/80 bg-slate-950/70 hover:border-indigoSoft/70 hover:bg-slate-900/80"
                      }`}
                    >
                      <div className="flex flex-1 flex-col gap-0.5">
                        <span className="truncate text-[11px] font-semibold text-softWhite">
                          {subject.name || "Untitled subject"}
                        </span>
                        <span className="truncate text-[10px] text-slate-400">
                          {subject.fileName || "No syllabus name"}
                        </span>
                      </div>
                      <SubjectProgressCircle percentage={progress} />
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 border-t border-slate-800/80 pt-3">
                <JoinClassForm />
              </div>
            </aside>

            {/* Active subject syllabus tree */}
            <section className="glass-panel rounded-2xl p-4 sm:p-5">
              {!activeSubject ? (
                <div className="flex h-full items-center justify-center text-xs text-slate-400">
                  Select a subject from the left to explore its syllabus.
                </div>
              ) : (
                <div className="flex h-full flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">
                        Active subject
                      </p>
                      <p className="text-sm font-semibold text-softWhite">
                        {activeSubject.name || "Untitled subject"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-2 rounded-full bg-slate-900/80 px-3 py-1 text-[11px] text-slate-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        Live syllabus tree
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditMode((v) => !v)}
                        className={`rounded-full border px-3 py-1 text-[10px] font-medium transition ${
                          editMode
                            ? "border-emerald-500/80 bg-emerald-500/10 text-emerald-200"
                            : "border-slate-700/80 bg-slate-900/80 text-slate-200 hover:border-indigoSoft/70 hover:bg-slate-900"
                        }`}
                      >
                        {editMode ? "Done editing" : "Edit syllabus"}
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 flex-1 space-y-3 overflow-y-auto pr-1">
                    {activeSubject.syllabus.map((chapter) => {
                      const chapterDone = isChapterComplete(chapter);
                      return (
                      <div
                        key={chapter.id}
                        className="rounded-2xl border border-slate-800/80 bg-slate-950/70 p-3.5 shadow-sm shadow-slate-950/60"
                      >
                        <div className="mb-2 flex items-start justify-between gap-2">
                          <div className="flex flex-col gap-1">
                            {editMode ? (
                              <input
                                type="text"
                                value={chapter.title}
                                onChange={(e) =>
                                  handleChapterTitleChange(
                                    activeSubject.id,
                                    chapter.id,
                                    e.target.value,
                                  )
                                }
                                className="w-full rounded-md border border-slate-700/80 bg-slate-900/80 px-2 py-1 text-[11px] font-semibold text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                              />
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                {activeSubject.dbId ? (
                                  <Link
                                    href={`/student/subject/${activeSubject.dbId}/chapter/${chapter.id}`}
                                    className="text-xs font-semibold text-softWhite hover:text-indigoSoft transition"
                                  >
                                    {chapter.title}
                                  </Link>
                                ) : (
                                  <p className="text-xs font-semibold text-softWhite">
                                    {chapter.title}
                                  </p>
                                )}
                                {chapterDone && activeSubject.dbId && (
                                  <Link
                                    href={`/student/subject/${activeSubject.dbId}/chapter/${chapter.id}/quiz`}
                                    className="inline-flex items-center gap-1 rounded-full bg-indigoSoft px-2.5 py-0.5 text-[9px] font-semibold text-softWhite shadow-[0_0_16px_rgba(79,70,229,0.7)] animate-pulse"
                                  >
                                    <Sparkles className="h-2.5 w-2.5" />
                                    Take Quiz
                                  </Link>
                                )}
                              </div>
                            )}                            {chapter.manual && (
                              <span className="inline-flex w-fit items-center rounded-full bg-amber-500/10 px-2 py-0.5 text-[9px] font-semibold text-amber-300">
                                Manual
                              </span>
                            )}
                          </div>
                          {editMode && (
                            <button
                              type="button"
                              onClick={() =>
                                handleDeleteChapter(activeSubject.id, chapter.id)
                              }
                              className="text-slate-500 hover:text-rose-400"
                              aria-label="Delete chapter"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {chapter.subtopics.map((subtopic) => {
                            const isCurrent =
                              currentSubtopicDetails?.subtopic.id === subtopic.id &&
                              activeSubject.id ===
                                currentSubtopicDetails.subject.id &&
                              chapter.id === currentSubtopicDetails.chapter.id;
                            const isCompleted = subtopic.completed;
                            return (
                              <button
                                key={subtopic.id}
                                type="button"
                                onClick={() =>
                                  handleSubtopicSelect(
                                    activeSubject.id,
                                    chapter.id,
                                    subtopic.id,
                                  )
                                }
                                className={`flex flex-col items-start gap-1 rounded-xl border px-3 py-2 text-left text-xs transition ${
                                  isCompleted
                                    ? "border-emerald-500/80 bg-emerald-950/30 text-emerald-50"
                                    : isCurrent
                                      ? "border-indigoSoft/90 bg-indigoDeep/50 text-softWhite"
                                      : "border-slate-800/80 bg-slate-900/70 text-slate-200 hover:border-indigoSoft/60 hover:bg-slate-900"
                                }`}
                              >
                                <div className="flex w-full items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="text-[10px] font-semibold tracking-wide">
                                      {subtopic.code}
                                    </span>
                                    {subtopic.manual && (
                                      <span className="inline-flex items-center rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300">
                                        Manual
                                      </span>
                                    )}
                                  </div>
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      isCompleted
                                        ? "bg-emerald-400"
                                        : isCurrent
                                          ? "bg-indigoSoft"
                                          : "bg-slate-600"
                                    }`}
                                  />
                                </div>
                                {editMode ? (
                                  <input
                                    type="text"
                                    value={subtopic.title}
                                    onChange={(e) =>
                                      handleSubtopicTitleChange(
                                        activeSubject.id,
                                        chapter.id,
                                        subtopic.id,
                                        e.target.value,
                                      )
                                    }
                                    className="w-full rounded-md border border-slate-700/80 bg-slate-900/80 px-2 py-1 text-[11px] text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                                  />
                                ) : (
                                  <p className="line-clamp-2 text-[11px]">
                                    {subtopic.title}
                                  </p>
                                )}
                              </button>
                            );
                          })}
                        </div>
                        {editMode && (
                          <button
                            type="button"
                            onClick={() =>
                              handleAddSubtopic(activeSubject.id, chapter.id)
                            }
                            className="mt-2 inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-900/80 px-2.5 py-1 text-[10px] text-slate-200 hover:border-indigoSoft/70 hover:bg-slate-900"
                          >
                            <span>+ Add sub-topic</span>
                          </button>
                        )}
                      </div>
                    );})}                    {editMode && (
                      <button
                        type="button"
                        onClick={() => handleAddChapter(activeSubject.id)}
                        className="mt-1 inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1 text-[11px] text-slate-200 hover:border-indigoSoft/70 hover:bg-slate-900"
                      >
                        <span>+ Add chapter</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Resource & AI panel */}
            <section className="glass-panel relative rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">
                    Learning pane
                  </p>
                  <p className="text-sm font-semibold text-softWhite">
                    {currentSubtopicDetails
                      ? currentSubtopicDetails.subtopic.title
                      : "Select a sub-topic to get started"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAiChatOpen((v) => !v)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-indigoSoft/70 bg-indigoSoft/20 text-indigoSoft shadow-md shadow-indigo-500/40 transition hover:bg-indigoSoft/40"
                  aria-label="Open AI Tutor chat"
                >
                  <MessageCircle className="h-4 w-4" />
                </button>
              </div>

              {currentSubtopicDetails ? (
                <>
                  <div className="mt-3 inline-flex gap-1 rounded-full border border-slate-800/80 bg-slate-900/70 p-1 text-[11px]">
                    {(["Videos", "Notes", "Practice"] as LearningTab[]).map(
                      (tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setActiveTab(tab)}
                          className={`rounded-full px-3 py-1 font-medium transition ${
                            activeTab === tab
                              ? "bg-indigoSoft/90 text-softWhite shadow-[0_0_16px_rgba(79,70,229,0.7)]"
                              : "text-slate-300 hover:bg-slate-800/80"
                          }`}
                        >
                          {tab}
                        </button>
                      ),
                    )}
                  </div>

                  <div className="mt-4 flex-1 space-y-3">
                    <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3.5 text-xs text-slate-300 shadow-sm shadow-slate-950/60">
                      {activeTab === "Videos" && (
                        <div className="space-y-3">
                          <div className="flex items-center gap-2 text-[11px] text-slate-400">
                            <PlayCircle className="h-4 w-4 text-indigoSoft" />
                            <span>Recommended explainers for this topic</span>
                          </div>
                          <p>
                            Embedded videos are mocked for now. In a live
                            version, we&apos;d surface curated lectures aligned
                            with <span className="font-medium">1–2 key ideas</span>{" "}
                            from this syllabus node.
                          </p>
                          <div className="mt-2 aspect-video w-full overflow-hidden rounded-lg border border-slate-800/80 bg-slate-900/80">
                            <iframe
                              className="h-full w-full"
                              src="https://www.youtube.com/embed/Zc24R3q7hdo"
                              title="Physics lecture placeholder"
                              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                              allowFullScreen
                            />
                          </div>
                        </div>
                      )}

                      {activeTab === "Notes" && (
                        <div className="space-y-3">
                          {matchingTeacherResources.length > 0 ? (
                            <>
                              <p>
                                Teacher-published resources mapped to this
                                syllabus node.
                              </p>
                              <div className="space-y-2">
                                {matchingTeacherResources.map((res) => (
                                  <div
                                    key={res.id}
                                    className="flex items-start justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-900/80 p-2.5 text-[11px]"
                                  >
                                    <div>
                                      <p className="font-semibold text-softWhite">
                                        {res.title}
                                      </p>
                                      <p className="text-slate-400">
                                        {res.subjectLabel} • {res.subtopicCode} ·{" "}
                                        {res.subtopicTitle}
                                      </p>
                                      <p className="text-slate-500">
                                        PDF: {res.fileName}
                                      </p>
                                    </div>
                                    <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                                      Teacher note
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </>
                          ) : (
                            <>
                              <p>
                                Notes and PDF excerpts for this topic would
                                appear here once your syllabus is fully parsed.
                                Think key definitions, worked examples, and
                                formula sheets.
                              </p>
                              <div className="rounded-lg border border-dashed border-slate-700/80 bg-slate-900/70 p-3 text-[11px] text-slate-400">
                                Placeholder preview area for highlights
                                extracted from your syllabus PDF. Any
                                teacher-published notes for this sub-topic will
                                also show up here.
                              </div>
                            </>
                          )}
                        </div>
                      )}

                      {activeTab === "Practice" && (
                        <div className="space-y-3">
                          <p>
                            Generate focused practice for this topic, tuned to
                            your syllabus and upcoming assessments.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setQuizOpen(true);
                            }}
                            disabled={!currentSubtopicDetails}
                            className="btn-primary inline-flex items-center gap-2 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <span>Start quick quiz</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-3 text-[11px] text-slate-400">
                      <span>
                        Chapter:{" "}
                        <span className="font-medium text-slate-200">
                          {currentSubtopicDetails.chapter.title}
                        </span>
                      </span>
                      <span>
                        Subject progress:{" "}
                        <span className="font-semibold text-emerald-400">
                          {progressBySubjectId.get(
                            currentSubtopicDetails.subject.id,
                          ) ?? 0}
                          %
                        </span>
                      </span>
                    </div>

                    <div className="mt-1 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => void handleMarkAsDone()}
                        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[11px] font-medium transition ${
                          isCurrentSubtopicCompleted
                            ? "border-emerald-500/80 bg-emerald-950/40 text-emerald-100"
                            : "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-emerald-500/70 hover:bg-slate-900"
                        }`}
                      >
                        <span>
                          {isCurrentSubtopicCompleted
                            ? "Marked as complete"
                            : "Mark this sub-topic complete"}
                        </span>
                      </button>
                      {currentSubtopicLevel && (
                        <div
                          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-medium ${
                            currentSubtopicLevel.level === "Intelligent"
                              ? "border-emerald-500/80 bg-emerald-500/10 text-emerald-200"
                              : "border-indigoSoft/70 bg-indigoSoft/10 text-indigoSoft"
                          }`}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                          <span>{currentSubtopicLevel.level} level</span>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="mt-4 rounded-xl border border-dashed border-slate-800/80 bg-slate-950/70 p-4 text-xs text-slate-400">
                  Choose a sub-topic from the syllabus tree to open learning
                  resources and AI support for that node.
                </div>
              )}

              {/* Floating AI Tutor chat */}
              {aiChatOpen && (
                <div className="pointer-events-auto absolute bottom-16 right-4 w-64 rounded-2xl border border-slate-800/90 bg-slate-950/95 p-3 text-xs text-slate-200 shadow-xl shadow-slate-950/80">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-indigoSoft">
                      AI tutor
                    </span>
                    <button
                      type="button"
                      onClick={() => setAiChatOpen(false)}
                      className="text-[10px] text-slate-400 hover:text-slate-200"
                    >
                      Close
                    </button>
                  </div>
                  {aiReply && (
                    <div className="mb-2 rounded-lg border border-slate-800/80 bg-slate-900/90 p-2 text-[11px] text-slate-200">
                      {aiReply}
                    </div>
                  )}
                  <form
                    className="space-y-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSendAiMessage();
                    }}
                  >
                    <input
                      type="text"
                      value={aiMessage}
                      onChange={(e) => setAiMessage(e.target.value)}
                      placeholder="e.g., Explain this concept in simple terms"
                      className="w-full rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 text-[11px] text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                    />
                    <button
                      type="submit"
                      disabled={aiIsSending || !aiMessage.trim()}
                      className="btn-primary w-full justify-center px-3 py-1.5 text-[11px] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {aiIsSending ? "Sending..." : "Send question"}
                    </button>
                  </form>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
      {currentSubtopicDetails && (
        <SmartQuizModal
          open={quizOpen}
          onClose={() => setQuizOpen(false)}
          subjectName={currentSubtopicDetails.subject.name}
          subtopicTitle={currentSubtopicDetails.subtopic.title}
          onComplete={handleQuizComplete}
        />
      )}
    </div>
  );
}

