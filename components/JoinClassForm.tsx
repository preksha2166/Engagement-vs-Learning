"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Users } from "lucide-react";
import { invalidateStudentDashboard } from "@/lib/queries/student-keys";

export function JoinClassForm() {
  const queryClient = useQueryClient();
  const [code, setCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joinedName, setJoinedName] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!code.trim() || joining) return;

    setJoining(true);
    setError(null);
    setJoinedName(null);

    try {
      const res = await fetch("/api/subjects/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        name?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Could not join that class.");
      }

      setJoinedName(data.name ?? "class");
      setCode("");
      await invalidateStudentDashboard(queryClient);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join that class.");
    } finally {
      setJoining(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
        <Users className="h-3.5 w-3.5" />
        Join a class
      </p>
      <div className="flex gap-2">
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Join code"
          maxLength={12}
          autoComplete="off"
          className="min-w-0 flex-1 rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 font-mono text-[11px] uppercase tracking-widest text-softWhite placeholder:font-sans placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-500 focus:border-indigoSoft focus:outline-none focus:ring-1 focus:ring-indigoSoft"
        />
        <button
          type="submit"
          disabled={!code.trim() || joining}
          className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {joining && <Loader2 className="h-3 w-3 animate-spin" />}
          Join
        </button>
      </div>
      {error && <p className="text-[11px] text-rose-400">{error}</p>}
      {joinedName && (
        <p className="text-[11px] text-emerald-400">Joined {joinedName}.</p>
      )}
    </form>
  );
}
