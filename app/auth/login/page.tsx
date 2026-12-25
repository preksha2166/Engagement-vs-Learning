"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { LogIn, Mail, Lock } from "lucide-react";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();
  const supabase = createClient();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (signInError) {
        throw new Error(signInError.message);
      }

      const res = await fetch("/api/auth/me");
      if (!res.ok) {
        throw new Error("Failed to fetch user role");
      }

      const data = await res.json();

      if (data.role === "STUDENT") {
        router.push("/student/dashboard");
      } else if (data.role === "TEACHER") {
        router.push("/teacher/dashboard");
      } else {
        router.push("/");
      }
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "An error occurred during login");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="glass-panel w-full max-w-md p-8 rounded-2xl">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-4">
            <div className="bg-indigoSoft/20 p-3 rounded-full">
              <LogIn className="w-8 h-8 text-accentSky" />
            </div>
          </div>
          <h2 className="text-3xl font-bold text-softWhite mb-2">
            Sign in to <span className="bg-gradient-to-r from-accentSky to-indigoSoft bg-clip-text text-transparent">AI Tutor</span>
          </h2>
          <p className="text-slate-400">Welcome back! Please enter your details.</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-5">
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1" htmlFor="email">
              Email Address
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Mail className="h-5 w-5 text-slate-500" />
              </div>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-700/70 bg-slate-900/60 pl-10 pr-3 py-2.5 text-sm text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                placeholder="you@example.com"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1" htmlFor="password">
              Password
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Lock className="h-5 w-5 text-slate-500" />
              </div>
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-700/70 bg-slate-900/60 pl-10 pr-3 py-2.5 text-sm text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                placeholder="••••••••"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 bg-red-950/50 border border-red-900/50 rounded-lg text-red-200 text-sm">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="btn-primary w-full py-2.5 rounded-lg font-medium transition-all"
          >
            {isLoading ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="mt-6 text-center text-sm text-slate-400">
          Don&apos;t have an account?{" "}
          <Link href="/auth/signup" className="text-accentSky hover:text-indigoSoft transition-colors font-medium">
            Sign up
          </Link>
        </div>
      </div>
    </div>
  );
}
