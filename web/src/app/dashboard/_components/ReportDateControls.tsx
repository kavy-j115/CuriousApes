"use client";

import { useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useNav } from "./NavProgress";
import { Calendar } from "lucide-react";

function isoDaysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  // The viewer's own calendar date: toISOString() is UTC, a day behind in India before 05:30.
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Everything stops at yesterday: the current day is left out until it is whole.
const YESTERDAY = () => isoDaysAgo(1);

function monthStart(): string {
  return `${YESTERDAY().slice(0, 8)}01`;
}

const PRESETS: { label: string; from: () => string; to: () => string }[] = [
  { label: "7D", from: () => isoDaysAgo(7), to: () => YESTERDAY() },
  { label: "30D", from: () => isoDaysAgo(30), to: () => YESTERDAY() },
  { label: "90D", from: () => isoDaysAgo(90), to: () => YESTERDAY() },
];

// The two boxes are only a draft until Apply: a date input reports every keystroke (year 0002,
// 0020, ...) and one box alone is not a range, so navigating on each change showed wrong ranges.
function CustomRange({ from, to, onApply }: { from: string; to: string; onApply: (from: string, to: string) => void }) {
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  const max = YESTERDAY();
  const valid = start >= "2000-01-01" && end >= start && end <= max;
  const inputClass =
    "rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-200 focus:border-zinc-600 focus:outline-none";

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onApply(start, end);
      }}
    >
      <input type="date" max={max} value={start} onChange={(e) => setStart(e.target.value)} className={inputClass} aria-label="From date" />
      <span className="text-zinc-600">–</span>
      <input type="date" max={max} value={end} onChange={(e) => setEnd(e.target.value)} className={inputClass} aria-label="To date" />
      <button type="submit" disabled={!valid} className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40">
        Apply
      </button>
    </form>
  );
}

// Client selection lives in the top bar's ClientDropdown now, so this only
// handles the date range -- copies the existing searchParams forward
// (preserving `client`, `view`, etc.) rather than rebuilding the query
// string from scratch.
export default function ReportDateControls({ defaultRange = "month" }: { defaultRange?: "month" | "30d" }) {
  const { navigate: nav } = useNav();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [customOpen, setCustomOpen] = useState(false);

  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  // With nothing in the URL the page shows its default range -- this month on
  // Reports, the last 30 days on the dashboard -- so that button reads as active.
  const activePreset =
    PRESETS.find((p) => p.from() === from && p.to() === to)?.label ?? (!from && !to && defaultRange === "30d" ? "30D" : null);
  // No range in the URL = the default "this month so far" view.
  const isThisMonth = !from && !to && defaultRange === "month";

  function navigate(next: { from?: string; to?: string }) {
    const params = new URLSearchParams(searchParams.toString());
    const f = next.from ?? from;
    const t = next.to ?? to;
    if (f) params.set("from", f);
    else params.delete("from");
    if (t) params.set("to", t);
    else params.delete("to");
    nav(`${pathname}?${params.toString()}`);
  }

  // What the page is showing now, so the custom boxes never start empty.
  const shownFrom = from || (defaultRange === "30d" ? isoDaysAgo(30) : monthStart());
  const shownTo = to || from || YESTERDAY();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap items-center gap-1 rounded-full bg-zinc-900 p-1">
        <button
          onClick={() => {
            setCustomOpen(false);
            navigate({ from: monthStart(), to: YESTERDAY() });
          }}
          className={`rounded-full px-3 py-1 text-sm font-medium transition-colors ${
            (isThisMonth || (from === monthStart() && to === YESTERDAY())) && !customOpen ? "bg-accent text-white" : "text-zinc-400 hover:text-zinc-100"
          }`}
        >
          {new Date().getDate() === 1 ? "Last month" : "This month"}
        </button>
        {PRESETS.map((p) => (
          <button
            key={p.label}
            onClick={() => {
              setCustomOpen(false);
              navigate({ from: p.from(), to: p.to() });
            }}
            className={`rounded-full px-3 py-1 text-sm font-medium transition-colors ${
              activePreset === p.label && !customOpen
                ? "bg-accent text-white"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            {p.label}
          </button>
        ))}
        <button
          onClick={() => setCustomOpen((v) => !v)}
          className={`flex items-center gap-1 rounded-full px-3 py-1 text-sm font-medium transition-colors ${
            customOpen || (from && !activePreset)
              ? "bg-accent text-white"
              : "text-zinc-400 hover:text-zinc-100"
          }`}
        >
          <Calendar size={14} /> Custom
        </button>
      </div>

      {(customOpen || (from && !activePreset)) && (
        <div className="flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1">
          <CustomRange key={`${shownFrom}|${shownTo}`} from={shownFrom} to={shownTo} onApply={(f, t) => navigate({ from: f, to: t })} />
          {(from || to) && (
            <button
              onClick={() => {
                setCustomOpen(false);
                navigate({ from: "", to: "" });
              }}
              className="text-xs text-zinc-500 hover:underline"
            >
              clear
            </button>
          )}
        </div>
      )}
    </div>
  );
}
