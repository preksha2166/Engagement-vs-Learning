"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  PlayCircle,
  Sparkles,
} from "lucide-react";
import type {
  CuratedPdf,
  CuratedVideo,
  CuratedWebsite,
} from "@/lib/schemas/resources";
import { invalidateStudentDashboard } from "@/lib/queries/student-keys";

type CuratedResources = {
  videos: CuratedVideo[];
  pdfs: CuratedPdf[];
  websites: CuratedWebsite[];
};

type SubtopicContext = {
  subtopicTitle: string;
  chapterTitle: string;
  subjectName: string;
  tier: string;
  completed: boolean;
  chapterComplete: boolean;
};

function ResourceSkeleton() {
  return (
    <div className="space-y-8 animate-pulse">
      {[1, 2, 3].map((section) => (
        <div key={section} className="space-y-3">
          <div className="h-4 w-32 rounded bg-slate-800/80" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((card) => (
              <div
                key={card}
                className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3"
              >
                <div className="mb-3 aspect-video w-full rounded-lg bg-slate-800/80" />
                <div className="mb-2 h-3 w-3/4 rounded bg-slate-800/80" />
                <div className="h-2.5 w-1/2 rounded bg-slate-800/60" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function VideoCard({ video }: { video: CuratedVideo }) {
  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-slate-800/80 bg-slate-950/70 shadow-sm shadow-slate-950/60 transition hover:border-indigoSoft/50">
      <div className="relative aspect-video w-full overflow-hidden bg-slate-900/80">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={video.thumbnail}
          alt={video.title}
          className="h-full w-full object-cover"
        />
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <h3 className="line-clamp-2 text-xs font-semibold text-softWhite">
          {video.title}
        </h3>
        <p className="text-[10px] text-slate-400">{video.channelTitle}</p>
        <a
          href={`https://www.youtube.com/watch?v=${video.videoId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-primary mt-auto inline-flex w-fit items-center gap-1.5 px-3 py-1.5 text-[10px]"
        >
          <PlayCircle className="h-3.5 w-3.5" />
          Watch
        </a>
      </div>
    </article>
  );
}

function PdfCard({ pdf }: { pdf: CuratedPdf }) {
  return (
    <article className="flex flex-col gap-2 rounded-xl border border-slate-800/80 bg-slate-950/70 p-3.5 shadow-sm shadow-slate-950/60 transition hover:border-indigoSoft/50">
      <div className="flex items-start gap-2">
        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-indigoSoft" />
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 text-xs font-semibold text-softWhite">
            {pdf.title}
          </h3>
          <p className="mt-1 text-[10px] text-slate-400">{pdf.source}</p>
        </div>
      </div>
      <a
        href={pdf.url}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-primary inline-flex w-fit items-center gap-1.5 px-3 py-1.5 text-[10px]"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        View PDF
      </a>
    </article>
  );
}

function WebsiteCard({ site }: { site: CuratedWebsite }) {
  return (
    <article className="flex flex-col gap-2 rounded-xl border border-slate-800/80 bg-slate-950/70 p-3.5 shadow-sm shadow-slate-950/60 transition hover:border-indigoSoft/50">
      <div className="flex items-start gap-2">
        <Globe className="mt-0.5 h-4 w-4 shrink-0 text-indigoSoft" />
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 text-xs font-semibold text-softWhite">
            {site.title}
          </h3>
          <p className="mt-1 line-clamp-3 text-[10px] text-slate-400">
            {site.description}
          </p>
        </div>
      </div>
      <a
        href={site.url}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-primary inline-flex w-fit items-center gap-1.5 px-3 py-1.5 text-[10px]"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        Visit
      </a>
    </article>
  );
}

function EmptySection({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-700/80 bg-slate-900/50 p-4 text-center text-[11px] text-slate-400">
      {message}
    </div>
  );
}

export default function SubtopicResourcesPage() {
  const params = useParams<{
    subjectId: string;
    chapterId: string;
    subtopicId: string;
  }>();
  const queryClient = useQueryClient();

  const [context, setContext] = useState<SubtopicContext | null>(null);
  const [resources, setResources] = useState<CuratedResources | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [markingDone, setMarkingDone] = useState(false);
  const [markDoneError, setMarkDoneError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadResources() {
      setLoading(true);
      setError(null);

      try {
        const [profileRes, subjectsRes] = await Promise.all([
          fetch("/api/auth/me"),
          fetch("/api/subjects"),
        ]);

        if (!profileRes.ok || !subjectsRes.ok) {
          throw new Error("Failed to load your profile or subjects.");
        }

        const profile = await profileRes.json();
        const subjectsData = await subjectsRes.json();

        const tier =
          profile.currentTier === "ADVANCED" ||
          profile.currentTier === "POOR" ||
          profile.currentTier === "AVERAGE"
            ? profile.currentTier
            : "AVERAGE";

        const subject = (
          subjectsData.subjects as Array<{
            id: string;
            name: string;
            chapters: Array<{
              id: string;
              title: string;
              subtopics: Array<{ id: string; title: string }>;
            }>;
          }>
        ).find((s) => s.id === params.subjectId);

        const chapter = subject?.chapters.find((c) => c.id === params.chapterId);
        const subtopic = chapter?.subtopics.find(
          (s) => s.id === params.subtopicId,
        ) as { id: string; title: string; completed?: boolean } | undefined;

        if (!subject || !chapter || !subtopic) {
          throw new Error("Subtopic not found in your syllabus.");
        }

        const chapterSubtopics = chapter.subtopics as Array<{
          id: string;
          completed?: boolean;
        }>;
        const chapterComplete =
          chapterSubtopics.length > 0 &&
          chapterSubtopics.every((s) => s.completed === true);

        if (!cancelled) {
          setContext({
            subtopicTitle: subtopic.title,
            chapterTitle: chapter.title,
            subjectName: subject.name,
            tier,
            completed: subtopic.completed === true,
            chapterComplete,
          });
        }

        const resourcesRes = await fetch(
          `/api/curate-resources?subtopicId=${encodeURIComponent(params.subtopicId)}&tier=${encodeURIComponent(tier)}`,
        );

        if (!resourcesRes.ok) {
          const errData = await resourcesRes.json().catch(() => ({}));
          throw new Error(
            (errData as { error?: string }).error ??
              "Failed to load curated resources.",
          );
        }

        const data = (await resourcesRes.json()) as CuratedResources;

        if (!cancelled) {
          setResources(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Something went wrong.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadResources();

    return () => {
      cancelled = true;
    };
  }, [params.subjectId, params.chapterId, params.subtopicId]);

  const handleMarkAsDone = async () => {
    if (context?.completed || markingDone) return;

    setMarkingDone(true);
    setMarkDoneError(null);

    try {
      const res = await fetch(
        `/api/subtopic/${encodeURIComponent(params.subtopicId)}/complete`,
        { method: "PATCH" },
      );

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(
          (errData as { error?: string }).error ?? "Failed to mark as done.",
        );
      }

      const data = (await res.json()) as { completed?: boolean };
      if (data.completed !== true) {
        throw new Error("Failed to mark as done.");
      }

      const subjectsRes = await fetch("/api/subjects");
      let chapterComplete = false;
      if (subjectsRes.ok) {
        const subjectsData = await subjectsRes.json();
        const subject = (
          subjectsData.subjects as Array<{
            id: string;
            chapters: Array<{
              id: string;
              subtopics: Array<{ id: string; completed: boolean }>;
            }>;
          }>
        ).find((s) => s.id === params.subjectId);
        const chapter = subject?.chapters.find((c) => c.id === params.chapterId);
        chapterComplete =
          !!chapter &&
          chapter.subtopics.length > 0 &&
          chapter.subtopics.every((s) => s.completed === true);
      }

      await invalidateStudentDashboard(queryClient);

      setContext((prev) =>
        prev ? { ...prev, completed: true, chapterComplete } : prev,
      );
    } catch (err) {
      setMarkDoneError(
        err instanceof Error ? err.message : "Something went wrong.",
      );
    } finally {
      setMarkingDone(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/student/dashboard"
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1.5 text-[11px] text-slate-200 transition hover:border-indigoSoft/70 hover:bg-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to dashboard
        </Link>
        {context && (
          <span className="rounded-full border border-indigoSoft/40 bg-indigoDeep/30 px-3 py-1 text-[10px] font-medium text-indigoSoft">
            Tier: {context.tier}
          </span>
        )}
      </div>

      <header className="glass-panel rounded-2xl p-5 sm:p-6">
        {context ? (
          <>
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">
              {context.subjectName} · {context.chapterTitle}
            </p>
            <h1 className="mt-1 text-xl font-semibold text-softWhite sm:text-2xl">
              {context.subtopicTitle}
            </h1>
            <p className="mt-2 text-xs text-slate-400">
              Curated videos, PDFs, and study websites matched to your learning
              tier.
            </p>
            {context.chapterComplete && (
              <div className="mt-4 rounded-xl border border-indigoSoft/40 bg-indigoDeep/30 p-4">
                <p className="mb-3 text-xs text-slate-300">
                  All subtopics in this chapter are complete!
                </p>
                <Link
                  href={`/student/subject/${params.subjectId}/chapter/${params.chapterId}/quiz`}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigoSoft px-5 py-2.5 text-xs font-semibold text-softWhite shadow-[0_0_28px_rgba(79,70,229,0.7)] transition hover:bg-indigo-600 hover:shadow-[0_0_36px_rgba(79,70,229,0.9)] animate-pulse"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Take Quiz
                </Link>
              </div>
            )}
          </>
        ) : (
          <div className="animate-pulse space-y-2">
            <div className="h-3 w-48 rounded bg-slate-800/80" />
            <div className="h-6 w-72 rounded bg-slate-800/80" />
          </div>
        )}
      </header>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="glass-panel rounded-2xl p-5 sm:p-6">
        {loading ? (
          <ResourceSkeleton />
        ) : resources ? (
          <div className="space-y-8">
            <section>
              <div className="mb-3 flex items-center gap-2">
                <PlayCircle className="h-4 w-4 text-indigoSoft" />
                <h2 className="text-sm font-semibold text-softWhite">Videos</h2>
              </div>
              {resources.videos.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {resources.videos.map((video) => (
                    <VideoCard key={video.id} video={video} />
                  ))}
                </div>
              ) : (
                <EmptySection message="No videos found for this topic yet." />
              )}
            </section>

            <section>
              <div className="mb-3 flex items-center gap-2">
                <FileText className="h-4 w-4 text-indigoSoft" />
                <h2 className="text-sm font-semibold text-softWhite">PDFs</h2>
              </div>
              {resources.pdfs.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {resources.pdfs.map((pdf) => (
                    <PdfCard key={pdf.id} pdf={pdf} />
                  ))}
                </div>
              ) : (
                <EmptySection message="No PDF resources available for this topic." />
              )}
            </section>

            <section>
              <div className="mb-3 flex items-center gap-2">
                <Globe className="h-4 w-4 text-indigoSoft" />
                <h2 className="text-sm font-semibold text-softWhite">Websites</h2>
              </div>
              {resources.websites.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {resources.websites.map((site) => (
                    <WebsiteCard key={site.id} site={site} />
                  ))}
                </div>
              ) : (
                <EmptySection message="No study websites found for this topic." />
              )}
            </section>
          </div>
        ) : null}
      </div>

      {context && !loading && !error && (
        <div className="glass-panel flex flex-col items-stretch gap-3 rounded-2xl p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <p className="text-xs font-medium text-softWhite">
              Finished studying this subtopic?
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              Mark it complete to track your chapter progress.
            </p>
            {markDoneError && (
              <p className="mt-2 text-[11px] text-rose-300">{markDoneError}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleMarkAsDone()}
            disabled={context.completed || markingDone}
            className={
              context.completed
                ? "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/60 bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm disabled:cursor-not-allowed"
                : "btn-primary inline-flex shrink-0 items-center justify-center gap-1.5 px-5 py-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-60"
            }
          >
            {markingDone ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Saving...
              </>
            ) : context.completed ? (
              <>✓ Completed</>
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                Mark as Done
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
