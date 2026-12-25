"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Sparkles,
  Trophy,
} from "lucide-react";
import { invalidateStudentDashboard } from "@/lib/queries/student-keys";

type QuizQuestion = {
  id: string;
  questionText: string;
  options: string[];
};

type QuizData = {
  id: string;
  questions: QuizQuestion[];
};

type QuizResult = {
  score: number;
  tier: "POOR" | "AVERAGE" | "ADVANCED";
  pointsAwarded: number;
  totalPoints: number;
  percentComplete: number;
  subjectId: string;
};

type Phase = "loading" | "quiz" | "submitting" | "results";

const TIER_STYLES = {
  ADVANCED: {
    badge: "border-emerald-500/80 bg-emerald-500/15 text-emerald-200",
    glow: "shadow-[0_0_40px_rgba(16,185,129,0.4)]",
    message: "Excellent! You have mastered this chapter",
  },
  AVERAGE: {
    badge: "border-amber-500/80 bg-amber-500/15 text-amber-200",
    glow: "shadow-[0_0_40px_rgba(245,158,11,0.3)]",
    message: "Good job! Keep practicing to reach advanced level",
  },
  POOR: {
    badge: "border-rose-500/80 bg-rose-500/15 text-rose-200",
    glow: "shadow-[0_0_40px_rgba(244,63,94,0.3)]",
    message: "Keep going! Review the material and try again",
  },
} as const;

function parseOptions(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((o): o is string => typeof o === "string");
  }
  return [];
}

/** Loads the chapter's names, then its quiz (generating one if needed). */
async function fetchQuizData(
  subjectId: string,
  chapterId: string,
  onChapterInfo: (info: { subjectName: string; chapterTitle: string }) => void,
): Promise<QuizData> {
  const subjectsRes = await fetch("/api/subjects");
  if (!subjectsRes.ok) throw new Error("Failed to load chapter info.");

  const subjectsData = await subjectsRes.json();
  const subject = (
    subjectsData.subjects as Array<{
      id: string;
      name: string;
      chapters: Array<{ id: string; title: string }>;
    }>
  ).find((s) => s.id === subjectId);

  const chapter = subject?.chapters.find((c) => c.id === chapterId);
  if (!subject || !chapter) {
    throw new Error("Chapter not found.");
  }

  onChapterInfo({ subjectName: subject.name, chapterTitle: chapter.title });

  const quizRes = await fetch("/api/generate-quiz", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chapterId }),
  });

  if (!quizRes.ok) {
    const errData = await quizRes.json().catch(() => ({}));
    throw new Error(
      (errData as { error?: string }).error ?? "Failed to generate quiz.",
    );
  }

  const quizData = await quizRes.json();
  const rawQuiz = quizData.quiz as {
    id: string;
    questions: Array<{
      id: string;
      questionText: string;
      options: unknown;
    }>;
  };

  const questions: QuizQuestion[] = rawQuiz.questions.map((q) => ({
    id: q.id,
    questionText: q.questionText,
    options: parseOptions(q.options),
  }));

  if (questions.length === 0) {
    throw new Error("Quiz has no questions.");
  }

  return { id: rawQuiz.id, questions };
}

export default function ChapterQuizPage() {
  const params = useParams<{ subjectId: string; chapterId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [phase, setPhase] = useState<Phase>("loading");
  const [quiz, setQuiz] = useState<QuizData | null>(null);
  const [chapterTitle, setChapterTitle] = useState("");
  const [subjectName, setSubjectName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<number[]>([]);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [result, setResult] = useState<QuizResult | null>(null);
  const [showPointsAnim, setShowPointsAnim] = useState(false);

  // Starts a fetch and applies its results only in async callbacks, so it is
  // safe to call from an effect. Returns a cancel function for stale requests.
  const startQuizFetch = useCallback(() => {
    let cancelled = false;
    fetchQuizData(params.subjectId, params.chapterId, (info) => {
      if (cancelled) return;
      setSubjectName(info.subjectName);
      setChapterTitle(info.chapterTitle);
    }).then(
      (data) => {
        if (cancelled) return;
        setQuiz(data);
        setAnswers(new Array(data.questions.length).fill(-1));
        setPhase("quiz");
      },
      (err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Something went wrong.");
        setPhase("loading");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [params.chapterId, params.subjectId]);

  // Initial state is already "loading", so the first load needs no reset.
  useEffect(() => startQuizFetch(), [startQuizFetch]);

  const loadQuiz = () => {
    setPhase("loading");
    setError(null);
    setCurrentIndex(0);
    setAnswers([]);
    setSelectedOption(null);
    setResult(null);
    setShowPointsAnim(false);
    startQuizFetch();
  };

  const totalQuestions = quiz?.questions.length ?? 0;
  const currentQuestion = quiz?.questions[currentIndex];
  const allAnswered =
    answers.length === totalQuestions && answers.every((a) => a >= 0);

  const handleSelectOption = (optionIndex: number) => {
    setSelectedOption(optionIndex);
    setAnswers((prev) => {
      const next = [...prev];
      next[currentIndex] = optionIndex;
      return next;
    });
  };

  const handleNext = () => {
    if (currentIndex < totalQuestions - 1) {
      const nextIndex = currentIndex + 1;
      setCurrentIndex(nextIndex);
      setSelectedOption(answers[nextIndex] >= 0 ? answers[nextIndex] : null);
    }
  };

  const handlePrev = () => {
    if (currentIndex > 0) {
      const prevIndex = currentIndex - 1;
      setCurrentIndex(prevIndex);
      setSelectedOption(answers[prevIndex] >= 0 ? answers[prevIndex] : null);
    }
  };

  const handleSubmit = async () => {
    if (!quiz || !allAnswered) return;

    setPhase("submitting");

    try {
      const res = await fetch("/api/quiz/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quizId: quiz.id,
          answers: quiz.questions.map((q, i) => ({
            questionId: q.id,
            selectedIndex: answers[i],
          })),
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(
          (errData as { error?: string }).error ?? "Failed to submit quiz.",
        );
      }

      const data = (await res.json()) as QuizResult;
      setResult(data);
      setPhase("results");

      await invalidateStudentDashboard(queryClient);

      setTimeout(() => setShowPointsAnim(true), 400);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submit failed.");
      setPhase("quiz");
    }
  };

  const handleRetry = loadQuiz;

  const progressPct =
    totalQuestions > 0 ? ((currentIndex + 1) / totalQuestions) * 100 : 0;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 pb-10">
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href={`/student/subject/${params.subjectId}/chapter/${params.chapterId}`}
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1.5 text-[11px] text-slate-200 transition hover:border-indigoSoft/70 hover:bg-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to chapter
        </Link>
      </div>

      {error && phase !== "results" && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-200">
          {error}
          <button
            type="button"
            onClick={loadQuiz}
            className="ml-2 underline hover:text-rose-100"
          >
            Retry
          </button>
        </div>
      )}

      {phase === "loading" && !error && (
        <div className="glass-panel flex flex-col items-center justify-center gap-4 rounded-2xl p-12">
          <Loader2 className="h-8 w-8 animate-spin text-indigoSoft" />
          <p className="text-sm text-slate-400">Generating your quiz...</p>
        </div>
      )}

      {phase === "quiz" && quiz && currentQuestion && (
        <div className="glass-panel rounded-2xl p-5 sm:p-6">
          <div className="mb-1 text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">
            {subjectName} · {chapterTitle}
          </div>
          <h1 className="mb-4 text-lg font-semibold text-softWhite">
            Chapter Quiz
          </h1>

          {/* Progress bar */}
          <div className="mb-6 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>
                Question {currentIndex + 1} of {totalQuestions}
              </span>
              <span>{Math.round(progressPct)}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-800/80">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigoSoft to-accentEmerald transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <p className="mb-6 text-lg font-semibold leading-snug text-softWhite sm:text-xl sm:leading-relaxed">
            {currentQuestion.questionText}
          </p>

          <div className="grid gap-2.5">
            {currentQuestion.options.map((option, idx) => {
              const isSelected = selectedOption === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSelectOption(idx)}
                  className={`rounded-xl border px-4 py-3 text-left text-sm transition ${
                    isSelected
                      ? "border-indigoSoft/90 bg-indigoDeep/50 text-softWhite shadow-[0_0_16px_rgba(79,70,229,0.5)]"
                      : "border-slate-800/80 bg-slate-950/70 text-slate-200 hover:border-indigoSoft/50 hover:bg-slate-900/80"
                  }`}
                >
                  <span className="mr-2 font-semibold text-indigoSoft">
                    {String.fromCharCode(65 + idx)}.
                  </span>
                  {option}
                </button>
              );
            })}
          </div>

          <div className="mt-6 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handlePrev}
              disabled={currentIndex === 0}
              className="btn-secondary text-xs disabled:cursor-not-allowed disabled:opacity-40"
            >
              Previous
            </button>

            {currentIndex < totalQuestions - 1 ? (
              <button
                type="button"
                onClick={handleNext}
                disabled={selectedOption === null}
                className="btn-primary ml-auto text-xs disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={!allAnswered}
                className="btn-primary ml-auto inline-flex items-center gap-2 text-xs disabled:cursor-not-allowed disabled:opacity-50"
              >
                Submit Quiz
              </button>
            )}
          </div>

          {!allAnswered && currentIndex === totalQuestions - 1 && (
            <p className="mt-3 text-center text-[10px] text-slate-500">
              Answer all questions before submitting
            </p>
          )}
        </div>
      )}

      {phase === "submitting" && (
        <div className="glass-panel flex flex-col items-center justify-center gap-4 rounded-2xl p-12">
          <Loader2 className="h-8 w-8 animate-spin text-indigoSoft" />
          <p className="text-sm text-slate-400">Grading your answers...</p>
        </div>
      )}

      {phase === "results" && result && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className={`glass-panel rounded-2xl p-6 sm:p-8 text-center ${TIER_STYLES[result.tier].glow}`}
        >
          <CheckCircle2 className="mx-auto mb-4 h-10 w-10 text-indigoSoft" />
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">
            Quiz Complete
          </p>

          <motion.div
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 200, delay: 0.1 }}
            className="my-4"
          >
            <span className="text-6xl font-bold text-softWhite">
              {result.score}%
            </span>
          </motion.div>

          <span
            className={`inline-block rounded-full border px-4 py-1.5 text-xs font-semibold ${TIER_STYLES[result.tier].badge}`}
          >
            {result.tier}
          </span>

          <AnimatePresence>
            {showPointsAnim && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-4 flex items-center justify-center gap-2"
              >
                <Trophy className="h-4 w-4 text-amber-400" />
                <motion.span
                  initial={{ scale: 0.8 }}
                  animate={{ scale: [0.8, 1.2, 1] }}
                  transition={{ duration: 0.5 }}
                  className={`text-lg font-bold ${
                    result.pointsAwarded >= 10
                      ? "text-emerald-300"
                      : result.pointsAwarded >= 5
                        ? "text-amber-300"
                        : "text-slate-400"
                  }`}
                >
                  +{result.pointsAwarded}
                </motion.span>
                <span className="text-xs text-slate-400">
                  {result.pointsAwarded === 10
                    ? "Advanced bonus"
                    : result.pointsAwarded === 5
                      ? "Average bonus"
                      : "No points this time"}
                </span>
              </motion.div>
            )}
          </AnimatePresence>

          <p className="mt-5 text-sm text-slate-300">
            {TIER_STYLES[result.tier].message}
          </p>

          {result.tier === "POOR" && (
            <p className="mt-2 text-xs text-slate-400">
              Score 50%+ to earn points and reach Average tier.
            </p>
          )}

          <p className="mt-1 text-[11px] text-slate-500">
            Total points: {result.totalPoints}
          </p>

          <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
            {result.tier === "POOR" ? (
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex items-center gap-2 rounded-xl bg-indigoSoft px-6 py-3 text-sm font-semibold text-softWhite shadow-[0_0_24px_rgba(79,70,229,0.6)] transition hover:bg-indigo-600"
              >
                <RotateCcw className="h-4 w-4" />
                Retry Quiz
              </button>
            ) : (
              <button
                type="button"
                onClick={() => router.push("/student/dashboard")}
                className="inline-flex items-center gap-2 rounded-xl bg-indigoSoft px-6 py-3 text-sm font-semibold text-softWhite shadow-md shadow-indigo-500/30 transition hover:bg-indigo-600"
              >
                <Sparkles className="h-4 w-4" />
                Back to Dashboard
              </button>
            )}
          </div>
        </motion.div>
      )}
    </div>
  );
}
