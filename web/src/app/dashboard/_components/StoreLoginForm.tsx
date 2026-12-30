"use client";

import { useState } from "react";
import { createStoreLogin } from "../storeLoginActions";
import { MIN_PASSWORD_LENGTH } from "@/lib/passwordRules";

const INPUT = "mt-1 w-full rounded-md border border-zinc-800 bg-black px-3 py-2 text-sm text-zinc-100 outline-none focus:border-zinc-600";

export default function StoreLoginForm({ onCreated, onSkip }: { onCreated?: () => void; onSkip?: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_PASSWORD_LENGTH) return setError(`The password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (password !== confirm) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      const result = await createStoreLogin({ email, password });
      if ("error" in result) setError(result.error);
      else {
        setCreated(result.email);
        onCreated?.();
      }
    } catch {
      setError("Couldn't reach the server. Please try again.");
    }
    setBusy(false);
  }

  if (created) {
    return (
      <p className="text-sm text-zinc-300">
        Your login is ready. Sign in on this website with <strong className="text-zinc-50">{created}</strong> and your new password.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="text-xs text-zinc-400">
        Email (your user ID)
        <input className={INPUT} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="text-xs text-zinc-400">
        Password (at least {MIN_PASSWORD_LENGTH} characters)
        <input className={INPUT} type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <label className="text-xs text-zinc-400">
        Confirm password
        <input className={INPUT} type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </label>
      {error && <p className="text-sm text-status-bad">{error}</p>}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy} className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy ? "Creating…" : "Create login"}
        </button>
        {onSkip && (
          <button type="button" onClick={onSkip} className="text-sm text-zinc-500 hover:text-zinc-300">
            Skip for now
          </button>
        )}
      </div>
    </form>
  );
}
