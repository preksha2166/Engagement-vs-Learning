"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { UserPlus, Mail, Lock, User, Building2, KeyRound } from "lucide-react";

export default function SignupPage() {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    gender: "",
    age: "",
    yearOfStudy: "",
    branch: "",
    collegeName: "",
    role: "STUDENT",
    teacherCode: ""
  });
  
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();
  const supabase = createClient();

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleRoleToggle = (role: string) => {
    setFormData(prev => ({ ...prev, role }));
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    if (formData.password.length < 6) {
      setError("Password must be at least 6 characters");
      setIsLoading(false);
      return;
    }

    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData)
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to sign up");
      }

      // Auto login
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: formData.email,
        password: formData.password,
      });

      if (signInError) {
        throw new Error("Account created, but failed to log in automatically.");
      }

      if (data.role === "STUDENT") {
        router.push("/student/setup");
      } else {
        router.push("/teacher/dashboard");
      }
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "An error occurred during signup");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 py-12">
      <div className="glass-panel w-full max-w-lg p-8 rounded-2xl">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-4">
            <div className="bg-indigoSoft/20 p-3 rounded-full">
              <UserPlus className="w-8 h-8 text-accentSky" />
            </div>
          </div>
          <h2 className="text-3xl font-bold text-softWhite mb-2">
            Create <span className="bg-gradient-to-r from-accentSky to-indigoSoft bg-clip-text text-transparent">your account</span>
          </h2>
          <p className="text-slate-400">Join AI Tutor today to start learning.</p>
        </div>

        <div className="flex p-1 mb-6 space-x-1 bg-slate-900/60 rounded-xl border border-slate-700/50">
          <button
            type="button"
            onClick={() => handleRoleToggle("STUDENT")}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${
              formData.role === "STUDENT" 
                ? "bg-indigoSoft text-softWhite shadow-md shadow-indigo-950/20" 
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Student
          </button>
          <button
            type="button"
            onClick={() => handleRoleToggle("TEACHER")}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${
              formData.role === "TEACHER" 
                ? "bg-indigoSoft text-softWhite shadow-md shadow-indigo-950/20" 
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Teacher
          </button>
        </div>

        <form onSubmit={handleSignup} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1" htmlFor="name">
                Full Name
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <User className="h-5 w-5 text-slate-500" />
                </div>
                <input
                  id="name"
                  name="name"
                  type="text"
                  required
                  value={formData.name}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-slate-700/70 bg-slate-900/60 pl-10 pr-3 py-2 text-sm text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                  placeholder="John Doe"
                />
              </div>
            </div>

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
                  name="email"
                  type="email"
                  required
                  value={formData.email}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-slate-700/70 bg-slate-900/60 pl-10 pr-3 py-2 text-sm text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                  placeholder="you@example.com"
                />
              </div>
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
                name="password"
                type="password"
                required
                minLength={6}
                value={formData.password}
                onChange={handleChange}
                className="w-full rounded-lg border border-slate-700/70 bg-slate-900/60 pl-10 pr-3 py-2 text-sm text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                placeholder="•••••••• (Min. 6 chars)"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1" htmlFor="gender">
                Gender
              </label>
              <select
                id="gender"
                name="gender"
                value={formData.gender}
                onChange={handleChange}
                className="w-full rounded-lg border border-slate-700/70 bg-slate-900/60 px-3 py-2 text-sm text-softWhite focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
              >
                <option value="">Select gender</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
                <option value="Prefer not to say">Prefer not to say</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1" htmlFor="age">
                Age
              </label>
              <input
                id="age"
                name="age"
                type="number"
                min="1"
                max="120"
                value={formData.age}
                onChange={handleChange}
                className="w-full rounded-lg border border-slate-700/70 bg-slate-900/60 px-3 py-2 text-sm text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                placeholder="e.g. 20"
              />
            </div>
          </div>

          {formData.role === "STUDENT" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1" htmlFor="yearOfStudy">
                  Year of Study
                </label>
                <select
                  id="yearOfStudy"
                  name="yearOfStudy"
                  value={formData.yearOfStudy}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-slate-700/70 bg-slate-900/60 px-3 py-2 text-sm text-softWhite focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                >
                  <option value="">Select year</option>
                  <option value="1st Year">1st Year</option>
                  <option value="2nd Year">2nd Year</option>
                  <option value="3rd Year">3rd Year</option>
                  <option value="4th Year">4th Year</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1" htmlFor="branch">
                  Branch
                </label>
                <select
                  id="branch"
                  name="branch"
                  value={formData.branch}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-slate-700/70 bg-slate-900/60 px-3 py-2 text-sm text-softWhite focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                >
                  <option value="">Select branch</option>
                  <option value="CSE">CSE</option>
                  <option value="ECE">ECE</option>
                  <option value="Mechanical">Mechanical</option>
                  <option value="Civil">Civil</option>
                  <option value="EEE">EEE</option>
                  <option value="IT">IT</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>
          )}

          {formData.role === "TEACHER" && (
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1" htmlFor="teacherCode">
                Teacher Access Code
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <KeyRound className="h-5 w-5 text-slate-500" />
                </div>
                <input
                  id="teacherCode"
                  name="teacherCode"
                  type="password"
                  required
                  autoComplete="off"
                  value={formData.teacherCode}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-slate-700/70 bg-slate-900/60 pl-10 pr-3 py-2 text-sm text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                  placeholder="Provided by your administrator"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1" htmlFor="collegeName">
              College Name
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Building2 className="h-5 w-5 text-slate-500" />
              </div>
              <input
                id="collegeName"
                name="collegeName"
                type="text"
                value={formData.collegeName}
                onChange={handleChange}
                className="w-full rounded-lg border border-slate-700/70 bg-slate-900/60 pl-10 pr-3 py-2 text-sm text-softWhite placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
                placeholder="University or College Name"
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
            className="btn-primary w-full py-2.5 rounded-lg font-medium transition-all mt-4"
          >
            {isLoading ? "Creating account..." : "Create account"}
          </button>
        </form>

        <div className="mt-6 text-center text-sm text-slate-400">
          Already have an account?{" "}
          <Link href="/auth/login" className="text-accentSky hover:text-indigoSoft transition-colors font-medium">
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
