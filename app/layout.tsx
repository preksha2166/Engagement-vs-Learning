import type { Metadata } from "next";
import Providers from "@/components/Providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Tutor",
  description: "Personalized AI-powered tutoring for students and teachers.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-950 text-softWhite">
        <Providers>
        <div className="flex min-h-screen flex-col">
          <header className="border-b border-slate-800/70 bg-slate-950/70 backdrop-blur">
            <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigoSoft/90 shadow-md shadow-indigo-500/50">
                  <span className="text-lg font-bold">AI</span>
                </div>
                <div className="flex flex-col">
                  <span className="text-sm font-semibold tracking-tight">
                    AI Tutor
                  </span>
                  <span className="text-xs text-slate-400">
                    Learn smarter. Teach better.
                  </span>
                </div>
              </div>
            </div>
          </header>

          <main className="flex-1">
            <div className="mx-auto flex h-full max-w-6xl flex-col px-4 py-8 sm:px-6 lg:px-8">
              {children}
            </div>
          </main>

          <footer className="border-t border-slate-800/70 bg-slate-950/80">
            <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
              <span>© {new Date().getFullYear()} AI Tutor. All rights reserved.</span>
              <span className="text-slate-600">
                Built for learners, educators, and AI-first classrooms.
              </span>
            </div>
          </footer>
        </div>
        </Providers>
      </body>
    </html>
  );
}

