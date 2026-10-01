"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Sparkles,
} from "lucide-react";

type SubtopicItem = {
  id: string;
  title: string;
  completed: boolean;
  orderIndex: number;
};

type ChapterData = {
  id: string;
  title: string;
  subjectName: string;
  subjectId: string;
  subtopics: SubtopicItem[];
};

function isChapterComplete(subtopics: SubtopicItem[]): boolean {
  return subtopics.length > 0 && subtopics.every((s) => s.completed);
}

export default function ChapterViewPage() {
  const params = useParams<{ subjectId: string; chapterId: string }>();
  const [chapter, setChapter] = useState<ChapterData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadChapter() {
      setLoading(true);
      setError(null);

      try {
        const res = await fetch("/api/subjects");
        if (!res.ok) throw new Error("Failed to load subjects.");

        const data = await res.json();
        const subject = (
          data.subjects as Array<{
            id: string;
            name: string;
            chapters: Array<{
              id: string;
              title: string;
              subtopics: Array<{
                id: string;
                title: string;
                orderIndex: number;
                completed: boolean;
              }>;
            }>;
          }>
        ).find((s) => s.id === params.subjectId);

        const ch = subject?.chapters.find((c) => c.id === params.chapterId);

        if (!subject || !ch) {
          throw new Error("Chapter not found in your syllabus.");
        }

        if (!cancelled) {
          setChapter({
            id: ch.id,
            title: ch.title,
            subjectName: subject.name,
            subjectId: subject.id,
            subtopics: [...ch.subtopics].sort(
              (a, b) => a.orderIndex - b.orderIndex,
            ),
          });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Something went wrong.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadChapter();

    return () => {
      cancelled = true;
    };
  }, [params.subjectId, params.chapterId]);

  const chapterComplete = chapter ? isChapterComplete(chapter.subtopics) : false;
  const completedCount = chapter?.subtopics.filter((s) => s.completed).length ?? 0;
  const totalCount = chapter?.subtopics.length ?? 0;
  const progressPct =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/student/dashboard"
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1.5 text-[11px] text-slate-200 transition hover:border-indigoSoft/70 hover:bg-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to dashboard
        </Link>
      </div>

      <header className="glass-panel rounded-2xl p-5 sm:p-6">
        {loading ? (
          <div className="animate-pulse space-y-3">
            <div className="h-3 w-40 rounded bg-slate-800/80" />
            <div className="h-7 w-64 rounded bg-slate-800/80" />
            <div className="h-2 w-full rounded bg-slate-800/60" />
          </div>
        ) : chapter ? (
          <>
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">
              {chapter.subjectName}
            </p>
            <h1 className="mt-1 text-xl font-semibold text-softWhite sm:text-2xl">
              {chapter.title}
            </h1>
            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  {completedCount} of {totalCount} subtopics done
                </span>
                <span className="font-semibold text-emerald-400">{progressPct}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800/80">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigoSoft to-accentEmerald transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          </>
        ) : null}
      </header>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-200">
          {error}
        </div>
      )}

      {chapter && (
        <div className="glass-panel rounded-2xl p-5 sm:p-6">
          <h2 className="mb-4 text-sm font-semibold text-softWhite">Subtopics</h2>
          <ul className="space-y-2">
            {chapter.subtopics.map((subtopic, idx) => (
              <li key={subtopic.id}>
                <Link
                  href={`/student/subject/${params.subjectId}/chapter/${params.chapterId}/subtopic/${subtopic.id}`}
                  className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm transition ${
                    subtopic.completed
                      ? "border-emerald-500/60 bg-emerald-950/20 text-emerald-50 hover:border-emerald-500/80"
                      : "border-slate-800/80 bg-slate-950/70 text-slate-200 hover:border-indigoSoft/60 hover:bg-slate-900/80"
                  }`}
                >
                  {subtopic.completed ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <Circle className="h-4 w-4 shrink-0 text-slate-500" />
                  )}
                  <div className="min-w-0 flex-1">
                    <span className="text-[10px] font-semibold text-slate-400">
                      {idx + 1}.
                    </span>{" "}
                    <span className="font-medium">{subtopic.title}</span>
                  </div>
                  {subtopic.completed && (
                    <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      Done
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>

          <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-slate-800/80 bg-slate-950/50 p-6 text-center">
            {chapterComplete ? (
              <>
                <p className="text-sm text-emerald-200/90">
                  All subtopics done — you&apos;re ready for the chapter quiz!
                </p>
                <Link
                  href={`/student/subject/${params.subjectId}/chapter/${params.chapterId}/quiz`}
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/60 bg-emerald-600 px-6 py-3 text-sm font-semibold text-white shadow-[0_0_28px_rgba(16,185,129,0.65),0_0_56px_rgba(16,185,129,0.35)] transition hover:bg-emerald-500 hover:shadow-[0_0_36px_rgba(16,185,129,0.85),0_0_72px_rgba(16,185,129,0.45)] animate-pulse"
                >
                  <Sparkles className="h-4 w-4" />
                  Take Quiz
                </Link>
              </>
            ) : (
              <>
                <p className="text-sm font-medium text-slate-300">
                  {completedCount} of {totalCount} subtopics done
                </p>
                <button
                  type="button"
                  disabled
                  className="inline-flex cursor-not-allowed items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/80 px-6 py-3 text-sm font-semibold text-slate-500 opacity-80"
                >
                  Complete all subtopics first
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
