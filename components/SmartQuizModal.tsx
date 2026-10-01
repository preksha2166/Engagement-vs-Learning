"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

export type QuizLevel = "Beginner" | "Medium" | "Intelligent";

type QuizQuestion = {
  id: number;
  prompt: string;
  options: string[];
  correctIndex: number;
};

export type QuizResult = {
  level: QuizLevel;
  score: number;
  pointsAwarded: number;
};

type SmartQuizModalProps = {
  open: boolean;
  subjectName: string;
  subtopicTitle: string;
  onClose: () => void;
  onComplete: (result: QuizResult) => void;
};

type Phase = "quiz" | "calculating" | "result";

export function SmartQuizModal({
  open,
  subjectName,
  subtopicTitle,
  onClose,
  onComplete,
}: SmartQuizModalProps) {
  const [phase, setPhase] = useState<Phase>("quiz");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<number[]>([]);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [result, setResult] = useState<QuizResult | null>(null);

  const questions: QuizQuestion[] = useMemo(
    () => [
      {
        id: 1,
        prompt: `Which best describes the main idea of "${subtopicTitle}" in ${subjectName}?`,
        options: [
          "It introduces unrelated background context",
          "It lays out the core definition and purpose of the concept",
          "It only lists formulas without explanation",
          "It focuses exclusively on exam tricks",
        ],
        correctIndex: 1,
      },
      {
        id: 2,
        prompt: "When approaching problems from this topic, what is the best first step?",
        options: [
          "Immediately plug numbers into a memorized formula",
          "Skim the question and guess based on intuition",
          "Carefully extract the given information and restate the goal",
          "Skip to the hardest part and work backwards",
        ],
        correctIndex: 2,
      },
      {
        id: 3,
        prompt: "If you get stuck on a question in this area, what strategy helps most?",
        options: [
          "Re-reading the question slowly and drawing a quick diagram or outline",
          "Trying random values until something works",
          "Ignoring the confusing parts and answering what you know",
          "Switching topics immediately",
        ],
        correctIndex: 0,
      },
      {
        id: 4,
        prompt: "Which of these reflects deep understanding rather than memorization?",
        options: [
          "Reciting every formula by heart",
          "Explaining the concept in your own words with a real-world example",
          "Solving questions only when they match examples exactly",
          "Remembering the page number in the textbook",
        ],
        correctIndex: 1,
      },
      {
        id: 5,
        prompt:
          "After finishing this quiz, what is the most effective next action to keep improving?",
        options: [
          "Forget about the topic until the exam",
          "Review mistakes and do 2–3 more targeted practice questions",
          "Only re-watch the longest video on the topic",
          "Skim random chapters from the textbook",
        ],
        correctIndex: 1,
      },
    ],
    [subjectName, subtopicTitle],
  );

  const currentQuestion = questions[currentIndex];

  useEffect(() => {
    if (!open) return;
    setPhase("quiz");
    setCurrentIndex(0);
    setAnswers([]);
    setSelectedOption(null);
    setResult(null);
  }, [open]);

  const handleNext = () => {
    if (selectedOption === null) return;

    const updatedAnswers = [...answers];
    updatedAnswers[currentIndex] = selectedOption;
    setAnswers(updatedAnswers);

    if (currentIndex < questions.length - 1) {
      setCurrentIndex((idx) => idx + 1);
      setSelectedOption(updatedAnswers[currentIndex + 1] ?? null);
    } else {
      setPhase("calculating");
      setTimeout(() => {
        const correctCount = questions.reduce((acc, q, idx) => {
          const answerIndex = updatedAnswers[idx];
          return acc + (answerIndex === q.correctIndex ? 1 : 0);
        }, 0);
        const rawScore = (correctCount / questions.length) * 100;
        const score = Math.round(rawScore);

        let level: QuizLevel;
        if (score < 40) {
          level = "Beginner";
        } else if (score <= 70) {
          level = "Medium";
        } else {
          level = "Intelligent";
        }

        const quizResult: QuizResult = {
          level,
          score,
          pointsAwarded: 50,
        };

        setResult(quizResult);
        setPhase("result");
        onComplete(quizResult);
      }, 1500);
    }
  };

  const handleClose = () => {
    onClose();
  };

  if (!open) return null;

  const questionProgressLabel = `Question ${currentIndex + 1} of ${
    questions.length
  }`;
  const progressPercent =
    ((currentIndex + (selectedOption !== null ? 1 : 0)) / questions.length) *
    100;

  return (
    <AnimatePresence>
      <motion.div
        className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 backdrop-blur-md"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
      >
        <motion.div
          className="glass-panel relative max-h-[90vh] w-full max-w-xl overflow-hidden rounded-3xl p-5 sm:p-6"
          initial={{ scale: 0.9, opacity: 0, y: 20 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.95, opacity: 0, y: 10 }}
          transition={{ type: "spring", stiffness: 210, damping: 22 }}
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-indigoSoft">
                Smart quiz
              </p>
              <p className="text-xs text-slate-300">
                {subjectName} • {subtopicTitle}
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="text-[11px] text-slate-400 hover:text-slate-100"
            >
              Close
            </button>
          </div>

          <div className="mb-3">
            <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
              <span>{questionProgressLabel}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/80">
              <motion.div
                className="h-full bg-gradient-to-r from-indigoSoft via-accentSky to-accentEmerald"
                style={{ width: `${progressPercent}%` }}
                transition={{ ease: "easeOut", duration: 0.35 }}
              />
            </div>
          </div>

          {phase === "quiz" && (
            <div className="space-y-4">
              <p className="text-sm font-medium text-softWhite">
                {currentQuestion.prompt}
              </p>
              <div className="space-y-2">
                {currentQuestion.options.map((option, idx) => {
                  const isSelected = selectedOption === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSelectedOption(idx)}
                      className={`w-full rounded-xl border px-3 py-2 text-left text-xs transition ${
                        isSelected
                          ? "border-indigoSoft/90 bg-indigoDeep/60 text-softWhite shadow-[0_0_18px_rgba(79,70,229,0.7)]"
                          : "border-slate-800/80 bg-slate-950/70 text-slate-200 hover:border-indigoSoft/70 hover:bg-slate-900/80"
                      }`}
                    >
                      {option}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 flex items-center justify-between gap-3 text-[11px] text-slate-400">
                <span>
                  Answer from intuition first; perfection isn&apos;t required.
                </span>
                <button
                  type="button"
                  onClick={handleNext}
                  disabled={selectedOption === null}
                  className={`btn-primary inline-flex items-center gap-2 px-4 py-1.5 text-[11px] ${
                    selectedOption === null
                      ? "cursor-not-allowed opacity-50"
                      : ""
                  }`}
                >
                  <span>
                    {currentIndex === questions.length - 1 ? "Finish quiz" : "Next"}
                  </span>
                </button>
              </div>
            </div>
          )}

          {phase === "calculating" && (
            <div className="flex flex-col items-center justify-center gap-3 py-8 text-center text-xs text-slate-300">
              <p className="text-sm font-semibold text-softWhite">
                Calculating your level…
              </p>
              <p>
                We&apos;re looking at your pattern of answers to place you on an
                adaptive path for this topic.
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/80">
                <motion.div
                  className="h-full w-1/3 bg-gradient-to-r from-indigoSoft via-accentSky to-accentEmerald"
                  animate={{ x: ["-20%", "120%"] }}
                  transition={{
                    duration: 1.2,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }}
                />
              </div>
            </div>
          )}

          {phase === "result" && result && (
            <div className="relative space-y-4">
              <div className="absolute inset-0 -z-10 overflow-hidden">
                <motion.div
                  className="pointer-events-none absolute -top-6 left-4 h-20 w-20 rounded-full bg-emerald-500/20 blur-2xl"
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.6 }}
                />
                <motion.div
                  className="pointer-events-none absolute -bottom-4 right-6 h-24 w-24 rounded-full bg-indigoSoft/30 blur-2xl"
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.8, delay: 0.1 }}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                    Your level
                  </p>
                  <p className="text-sm font-semibold text-softWhite">
                    {result.level} on this topic
                  </p>
                </div>
                <motion.div
                  className="flex items-center gap-2 rounded-full border border-emerald-500/80 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-300"
                  initial={{ scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 260, damping: 16 }}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  <span>+{result.pointsAwarded} AI points</span>
                </motion.div>
              </div>

              <p className="text-xs text-slate-300">
                Score:{" "}
                <span className="font-semibold text-softWhite">
                  {result.score}%
                </span>
              </p>

              <div className="rounded-xl border border-slate-800/80 bg-slate-950/80 p-3 text-[11px] text-slate-300">
                {result.level === "Beginner" && (
                  <>
                    <p className="mb-1 font-semibold text-emerald-300">
                      Beginner track unlocked
                    </p>
                    <p>
                      We recommend focusing on basic concepts. Check out these
                      foundational videos and{" "}
                      <span className="font-semibold">extra &quot;Simple&quot; PDFs</span>{" "}
                      to build intuition step by step.
                    </p>
                  </>
                )}
                {result.level === "Medium" && (
                  <>
                    <p className="mb-1 font-semibold text-emerald-300">
                      Practice track unlocked
                    </p>
                    <p>
                      Great job! Time to apply your knowledge with targeted
                      practice sets and problem-based learning for this topic.
                    </p>
                  </>
                )}
                {result.level === "Intelligent" && (
                  <>
                    <p className="mb-1 font-semibold text-emerald-300">
                      Intelligent track unlocked
                    </p>
                    <p>
                      Mastery achieved! You&apos;ve unlocked a{" "}
                      <span className="font-semibold">
                        quick-revision &quot;One-Shot&quot; summary PDF
                      </span>{" "}
                      for fast pre-exam refreshers.
                    </p>
                  </>
                )}
              </div>

              <div className="relative h-16">
                {Array.from({ length: 12 }).map((_, idx) => (
                  <motion.span
                    // eslint-disable-next-line react/no-array-index-key
                    key={idx}
                    className="pointer-events-none absolute h-1 w-1 rounded-full bg-emerald-400/70"
                    initial={{
                      x: "50%",
                      y: "50%",
                      opacity: 0,
                      scale: 0.5,
                    }}
                    animate={{
                      x: `${50 + (Math.random() - 0.5) * 80}%`,
                      y: `${40 + (Math.random() - 0.5) * 60}%`,
                      opacity: [0, 1, 0],
                      scale: [0.5, 1.1, 0.8],
                    }}
                    transition={{
                      duration: 1.4,
                      delay: 0.1 * idx,
                      repeat: Infinity,
                      repeatDelay: 1.6,
                    }}
                  />
                ))}
                <motion.div
                  className="absolute inset-0 flex items-center justify-center"
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 220, damping: 18 }}
                >
                  <div className="rounded-full border border-emerald-400/80 bg-emerald-500/10 px-4 py-1.5 text-[11px] font-semibold text-emerald-300 shadow-[0_0_24px_rgba(16,185,129,0.7)]">
                    Level up unlocked for this sub-topic
                  </div>
                </motion.div>
              </div>

              <div className="flex items-center justify-end pt-1">
                <button
                  type="button"
                  onClick={handleClose}
                  className="btn-primary inline-flex items-center gap-2 px-4 py-1.5 text-[11px]"
                >
                  <span>Back to dashboard</span>
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}

