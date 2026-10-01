"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle2, FileText, UploadCloud } from "lucide-react";

type Subject = {
  id: number;
  name: string;
  file: File | null;
};

const MAX_SUBJECTS = 8;

export default function StudentSetupPage() {
  const router = useRouter();

  const [step, setStep] = useState<1 | 2>(1);
  const [subjectCount, setSubjectCount] = useState<number | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [parseErrors, setParseErrors] = useState<Record<number, string>>({});
  const [parseProgress, setParseProgress] = useState<Record<number, 'pending' | 'parsing' | 'done' | 'error'>>({});

  const canContinueFromStep1 = subjectCount !== null;

  const allSubjectsComplete = useMemo(
    () =>
      subjects.length > 0 &&
      subjects.every((s) => s.name.trim().length > 0 && s.file),
    [subjects],
  );

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) {
        router.push("/");
        return;
      }
      setAuthChecked(true);
    });
  }, [router]);

  const handleSelectCount = (value: number) => {
    setSubjectCount(value);
  };

  const handleContinueFromStep1 = () => {
    if (!subjectCount) return;
    const initialSubjects: Subject[] = Array.from({ length: subjectCount }).map(
      (_, idx) => ({
        id: idx,
        name: "",
        file: null,
      }),
    );
    setSubjects(initialSubjects);
    setStep(2);
  };

  const updateSubject = (id: number, updates: Partial<Subject>) => {
    setSubjects((prev) =>
      prev.map((subject) =>
        subject.id === id ? { ...subject, ...updates } : subject,
      ),
    );
  };

  const handleDrop = (id: number, event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      return;
    }
    updateSubject(id, { file });
  };

  const handleFileInput = (
    id: number,
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      return;
    }
    updateSubject(id, { file });
  };

  const handleProcess = async () => {
    if (!allSubjectsComplete || isProcessing) return;
    setIsProcessing(true);
    setParseErrors({});

    const progress: Record<number, 'pending' | 'parsing' | 'done' | 'error'> = {};
    for (const s of subjects) {
      progress[s.id] = 'pending';
    }
    setParseProgress({ ...progress });

    let hasError = false;

    for (const subject of subjects) {
      progress[subject.id] = 'parsing';
      setParseProgress({ ...progress });

      try {
        const formData = new FormData();
        formData.append('file', subject.file!);
        formData.append('subjectName', subject.name.trim());

        const res = await fetch('/api/parse-syllabus', {
          method: 'POST',
          body: formData,
        });

        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || `Failed to parse ${subject.name}`);
        }

        progress[subject.id] = 'done';
        setParseProgress({ ...progress });
      } catch (err) {
        hasError = true;
        progress[subject.id] = 'error';
        setParseProgress({ ...progress });
        setParseErrors((prev) => ({
          ...prev,
          [subject.id]: err instanceof Error ? err.message : 'Unknown error',
        }));
      }
    }

    if (!hasError) {
      router.push('/student/dashboard');
    } else {
      setIsProcessing(false);
    }
  };

  if (!authChecked) {
    return null;
  }

  return (
    <div className="relative flex flex-1 flex-col gap-6 pb-10">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigoSoft">
            Student onboarding
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-softWhite sm:text-3xl">
            Set up your semester with{" "}
            <span className="bg-gradient-to-r from-indigoSoft via-accentSky to-accentEmerald bg-clip-text text-transparent">
              AI Tutor
            </span>
          </h1>
          <p className="max-w-2xl text-sm text-slate-300">
            We&apos;ll use your syllabi to build a personalized, AI-powered
            dashboard with timelines, reminders, and guided study plans.
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-5 sm:p-6 lg:p-7">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full border text-[11px] ${
                  step === 1
                    ? "border-indigoSoft bg-indigoSoft/20 text-softWhite"
                    : "border-slate-600/80 bg-slate-900/80 text-slate-200"
                }`}
              >
                1
              </span>
              <span>Subjects</span>
            </div>
            <div className="h-px flex-1 bg-gradient-to-r from-indigoSoft/60 via-slate-700/60 to-slate-800" />
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full border text-[11px] ${
                  step === 2
                    ? "border-indigoSoft bg-indigoSoft/20 text-softWhite"
                    : "border-slate-600/80 bg-slate-900/80 text-slate-200"
                }`}
              >
                2
              </span>
              <span>Syllabi upload</span>
            </div>
          </div>

          {step === 1 && (
            <div className="space-y-6">
              <div className="space-y-2">
                <h2 className="text-lg font-semibold text-softWhite">
                  How many subjects are you taking this semester?
                </h2>
                <p className="text-sm text-slate-300">
                  Choose a number to generate subject slots. You can always
                  adjust this later.
                </p>
              </div>

              <div className="grid grid-cols-4 gap-3 sm:grid-cols-8">
                {Array.from({ length: MAX_SUBJECTS }).map((_, idx) => {
                  const value = idx + 1;
                  const isActive = subjectCount === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => handleSelectCount(value)}
                      className={`group flex h-12 items-center justify-center rounded-xl border text-sm font-semibold transition ${
                        isActive
                          ? "border-indigoSoft bg-indigoSoft/90 text-softWhite shadow-[0_0_25px_rgba(79,70,229,0.55)]"
                          : "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-indigoSoft/80 hover:bg-slate-900"
                      }`}
                    >
                      <span className="relative">
                        {value}
                        {isActive && (
                          <motion.span
                            layoutId="subject-count-pill"
                            className="absolute -right-3 -top-2 h-5 w-5 rounded-full bg-accentEmerald/90 text-[10px] font-bold text-slate-950 shadow-md shadow-emerald-500/60"
                            initial={{ scale: 0, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ type: "spring", stiffness: 260, damping: 18 }}
                          >
                            ✓
                          </motion.span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col justify-between gap-3 pt-2 sm:flex-row sm:items-center">
                <div className="text-xs text-slate-400">
                  Hint: Most full-time students take 5–7 subjects.
                </div>
                <button
                  type="button"
                  onClick={handleContinueFromStep1}
                  disabled={!canContinueFromStep1}
                  className={`btn-primary group inline-flex items-center gap-2 px-5 py-2.5 text-sm ${
                    !canContinueFromStep1
                      ? "cursor-not-allowed opacity-50"
                      : "hover:-translate-y-[1px] hover:shadow-indigo-500/60"
                  }`}
                >
                  <span>Continue</span>
                  <motion.span
                    aria-hidden
                    className="inline-flex h-4 w-4 items-center justify-center"
                    animate={{ x: canContinueFromStep1 ? [0, 3, 0] : 0 }}
                    transition={{
                      duration: 0.9,
                      repeat: Infinity,
                      repeatDelay: 1.1,
                    }}
                  >
                    →
                  </motion.span>
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div className="space-y-2">
                <h2 className="text-lg font-semibold text-softWhite">
                  Upload your syllabi
                </h2>
                <p className="text-sm text-slate-300">
                  For each subject, give it a clear name and drop in the PDF
                  syllabus. We&apos;ll scan them to build your AI-powered
                  dashboard.
                </p>
              </div>

              <AnimatePresence initial={true}>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {subjects.map((subject, index) => {
                    const hasFile = Boolean(subject.file);
                    return (
                      <motion.div
                        key={subject.id}
                        initial={{ opacity: 0, y: 16 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 10 }}
                        transition={{
                          duration: 0.35,
                          delay: index * 0.08,
                          ease: "easeOut",
                        }}
                        className="flex flex-col rounded-2xl border border-slate-800/80 bg-slate-950/70 p-4 shadow-sm shadow-slate-950/60"
                      >
                        <div className="mb-3 flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-400">
                              Subject {index + 1}
                            </p>
                            <input
                              type="text"
                              value={subject.name}
                              onChange={(e) =>
                                updateSubject(subject.id, {
                                  name: e.target.value,
                                })
                              }
                              placeholder="e.g., Linear Algebra, Data Structures"
                              className="w-full rounded-lg border border-slate-700/70 bg-slate-900/60 px-3 py-2 text-sm text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                            />
                          </div>

                          <div className="flex items-center gap-1.5">
                            <FileText
                              className={`h-5 w-5 ${
                                hasFile
                                  ? "text-emerald-400 drop-shadow-[0_0_12px_rgba(16,185,129,0.8)]"
                                  : "text-slate-500"
                              }`}
                            />
                            <CheckCircle2
                              className={`h-4 w-4 ${
                                hasFile ? "text-emerald-400" : "text-slate-700"
                              }`}
                            />
                          </div>
                        </div>

                        <div
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => handleDrop(subject.id, e)}
                          className={`group relative flex flex-1 cursor-pointer flex-col items-center justify-center rounded-xl border px-4 py-6 text-center transition ${
                            hasFile
                              ? "border-emerald-500/70 bg-emerald-950/30"
                              : "border-dashed border-slate-700/80 bg-slate-900/60 hover:border-indigoSoft/80 hover:bg-slate-900"
                          }`}
                        >
                          <input
                            id={`file-input-${subject.id}`}
                            type="file"
                            accept="application/pdf"
                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                            onChange={(e) => handleFileInput(subject.id, e)}
                          />
                          <div className="pointer-events-none flex flex-col items-center gap-2">
                            <div className="flex items-center justify-center gap-2">
                              <UploadCloud className="h-5 w-5 text-indigoSoft" />
                              <p className="text-sm font-medium text-softWhite">
                                {hasFile
                                  ? subject.file?.name
                                  : "Drag & drop your PDF here"}
                              </p>
                            </div>
                            <p className="text-[11px] text-slate-400">
                              {hasFile
                                ? "Great! We’ll extract topics, deadlines, and assessments."
                                : "Or click to browse. Only PDF files are supported."}
                            </p>
                          </div>
                        </div>

                        {parseErrors[subject.id] && (
                          <p className="mt-1 text-[11px] text-rose-400">
                            {parseErrors[subject.id]}
                          </p>
                        )}
                        {parseProgress[subject.id] === 'parsing' && (
                          <p className="mt-1 text-[11px] text-indigoSoft animate-pulse">
                            Parsing syllabus…
                          </p>
                        )}
                        {parseProgress[subject.id] === 'done' && (
                          <p className="mt-1 text-[11px] text-emerald-400">
                            ✓ Parsed successfully
                          </p>
                        )}
                      </motion.div>
                    );
                  })}
                </div>
              </AnimatePresence>

              <div className="flex flex-col justify-between gap-3 pt-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="btn-secondary inline-flex items-center gap-2 text-xs"
                  disabled={isProcessing}
                >
                  <span>← Adjust subject count</span>
                </button>

                <button
                  type="button"
                  onClick={handleProcess}
                  disabled={!allSubjectsComplete || isProcessing}
                  className={`btn-primary group inline-flex items-center gap-2 px-5 py-2.5 text-sm ${
                    !allSubjectsComplete || isProcessing
                      ? "cursor-not-allowed opacity-50"
                      : "hover:-translate-y-[1px] hover:shadow-indigo-500/60"
                  }`}
                >
                  <span>Process syllabi &amp; build dashboard</span>
                  <motion.div
                    aria-hidden
                    className="relative flex h-4 w-4 items-center justify-center overflow-hidden rounded-full border border-indigoSoft/70 bg-slate-900/90"
                  >
                    <motion.span
                      className="h-[140%] w-[140%] bg-gradient-to-tr from-indigoSoft via-accentSky to-accentEmerald"
                      animate={{
                        x: isProcessing ? ["-30%", "30%", "-30%"] : 0,
                      }}
                      transition={{
                        duration: 1.4,
                        repeat: isProcessing ? Infinity : 0,
                        ease: "easeInOut",
                      }}
                    />
                  </motion.div>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {isProcessing && (
          <motion.div
            className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center bg-slate-950/70 backdrop-blur-md"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              className="glass-panel relative w-full max-w-md rounded-2xl p-6 text-center"
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              transition={{ type: "spring", stiffness: 210, damping: 20 }}
            >
              <div className="mb-4 text-xs font-semibold uppercase tracking-[0.24em] text-indigoSoft">
                AI scanning
              </div>
              <h2 className="mb-3 text-lg font-semibold text-softWhite">
                Analyzing your syllabi…
              </h2>
              <p className="mb-6 text-sm text-slate-300">
                Our models are extracting topics, assessments, and timelines to
                craft a personalized semester dashboard.
              </p>

              <div className="relative mb-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/80">
                <motion.div
                  className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-indigoSoft via-accentSky to-accentEmerald"
                  animate={{ x: ["-20%", "120%"] }}
                  transition={{
                    duration: 1.3,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }}
                />
              </div>

              <p className="text-[11px] text-slate-400">
                Tip: You&apos;ll be able to see extracted milestones and
                generated study paths on your dashboard.
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

