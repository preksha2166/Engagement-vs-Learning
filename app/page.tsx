/* eslint-disable react/jsx-no-comment-textnodes */
"use client";

import Link from "next/link";
import { ArrowRight, Sparkles, LayoutDashboard, Users } from "lucide-react";

export default function LandingPage() {
  return (
    <div className="flex flex-1 flex-col justify-center py-10">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 lg:flex-row lg:items-center">
        <div className="flex-1 space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigoSoft/30 bg-slate-950/80 px-3 py-1 text-[11px] text-slate-200 shadow-sm shadow-indigo-900/60">
            <Sparkles className="h-3.5 w-3.5 text-indigoSoft" />
            <span className="font-medium">
              Hyper-personalized AI-powered learning engine
            </span>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl font-semibold tracking-tight text-softWhite sm:text-4xl lg:text-5xl">
              Turn static syllabi into{" "}
              <span className="bg-gradient-to-r from-indigoSoft via-accentSky to-accentEmerald bg-clip-text text-transparent">
                adaptive learning paths
              </span>
              .
            </h1>
            <p className="max-w-xl text-sm text-slate-300 sm:text-[15px]">
              AI Tutor reads your syllabus PDFs, builds a dynamic dashboard for
              every student, and adapts difficulty in real time using Gemini 3
              Flash and smart quiz logic.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/student/setup"
              className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-sm"
            >
              <LayoutDashboard className="h-4 w-4" />
              <span>Preview student experience</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>

            <Link
              href="/teacher/dashboard"
              className="btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-sm"
            >
              <Users className="h-4 w-4" />
              <span>Go to educator portal</span>
            </Link>
          </div>

          <div className="grid gap-3 text-xs text-slate-300 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/80 p-3">
              <p className="text-[11px] font-semibold text-softWhite">
                Syllabus-to-dashboard
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                Parse PDFs into clean chapter trees and timelines in minutes.
              </p>
            </div>
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/80 p-3">
              <p className="text-[11px] font-semibold text-softWhite">
                Adaptive difficulty
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                Beginner, Medium, and Intelligent tracks driven by quiz data.
              </p>
            </div>
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/80 p-3">
              <p className="text-[11px] font-semibold text-softWhite">
                Teacher heatmaps
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                See exactly which sub-topics (like Physics 1.2) need attention.
              </p>
            </div>
          </div>
        </div>

        <div className="flex-1">
          <div className="glass-panel relative mx-auto max-w-md rounded-3xl p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between text-[11px] text-slate-300">
              <span className="font-semibold text-softWhite">
                Live learning snapshot
              </span>
              <span className="rounded-full bg-slate-900/80 px-2 py-0.5 text-[10px] text-slate-400">
                Demo data
              </span>
            </div>
            <div className="space-y-3 text-xs text-slate-200">
              <div className="flex items-center justify-between rounded-2xl border border-slate-800/80 bg-slate-950/80 px-3 py-2">
                <div>
                  <p className="text-[11px] font-semibold text-softWhite">
                    Physics 101 • 1.2 Newton&apos;s Laws
                  </p>
                  <p className="text-[11px] text-slate-400">
                    70% of students struggling
                  </p>
                </div>
                <span className="rounded-full bg-rose-900/50 px-2 py-1 text-[10px] font-semibold text-rose-200">
                  Heatmap spike
                </span>
              </div>
              <div className="rounded-2xl border border-slate-800/80 bg-slate-950/80 p-3">
                <p className="text-[11px] font-semibold text-softWhite">
                  Adaptive quiz outcome
                </p>
                <p className="mt-1 text-[11px] text-slate-300">
                  You&apos;re currently at <span className="font-semibold">Medium</span>{" "}
                  level on this topic. Next up: hint-based application problems.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-800/80 bg-slate-950/80 p-3">
                <p className="text-[11px] font-semibold text-softWhite">
                  Socratic AI Tutor
                </p>
                <p className="mt-1 text-[11px] text-slate-300">
                  Ask questions that stay anchored to your current chapter,
                  quiz history, and confidence level.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
