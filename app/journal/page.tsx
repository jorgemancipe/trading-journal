"use client";

import { useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import JournalTrades from "./JournalTrades";

type JournalEntry = {
  id: string;
  journal_date: string;
  session_notes: string | null;
  trading_focus: string | null;
  mistakes: string | null;
  lessons: string | null;
};

function todayLocalDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function JournalPage() {
  const [journalDate, setJournalDate] = useState(todayLocalDate);

  // Open a specific day from a link such as /journal?date=2026-12-17
  // (used by the Trading Calendar).
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("date");
    if (requested && /^\d{4}-\d{2}-\d{2}$/.test(requested)) {
      queueMicrotask(() => setJournalDate(requested));
    }
  }, []);
  const [notes, setNotes] = useState("");
  const [focus, setFocus] = useState("");
  const [mistakes, setMistakes] = useState("");
  const [lessons, setLessons] = useState("");
  const [entryId, setEntryId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
  let cancelled = false;

  async function loadEntry() {
    try {
      const supabase = createClient();

      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (cancelled) return;

      if (userError || !user) {
        throw userError ||
          new Error("No authenticated user was found.");
      }

      const { data, error: loadError } = await supabase
        .from("journal_entries")
        .select(
          "id, journal_date, session_notes, trading_focus, mistakes, lessons"
        )
        .eq("user_id", user.id)
        .eq("journal_date", journalDate)
        .maybeSingle();

      if (cancelled) return;

      if (loadError) {
        throw loadError;
      }

      const entry = data as JournalEntry | null;

      setEntryId(entry?.id || null);
      setNotes(entry?.session_notes || "");
      setFocus(entry?.trading_focus || "");
      setMistakes(entry?.mistakes || "");
      setLessons(entry?.lessons || "");

      setStatus(
        entry
          ? "Saved journal loaded from Supabase."
          : "No journal entry exists for this date yet."
      );

      setError("");
    } catch (loadFailure) {
      if (cancelled) return;

      console.error("Journal load failed:", loadFailure);

      setEntryId(null);
      setNotes("");
      setFocus("");
      setMistakes("");
      setLessons("");

      setError(
        loadFailure instanceof Error
          ? loadFailure.message
          : "Journal load failed."
      );

      setStatus("");
    } finally {
      if (!cancelled) {
        setLoading(false);
      }
    }
  }

  void loadEntry();

  return () => {
    cancelled = true;
  };
}, [journalDate]);


  async function saveJournal() {
    setSaving(true);
    setStatus("");
    setError("");

    try {
      const supabase = createClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        throw userError || new Error("No authenticated user was found.");
      }

      const { data, error: saveError } = await supabase
        .from("journal_entries")
        .upsert(
          {
            user_id: user.id,
            journal_date: journalDate,
            session_notes: notes,
            trading_focus: focus,
            mistakes,
            lessons,
            updated_at: new Date().toISOString(),
          },
          {
            onConflict: "user_id,journal_date",
          }
        )
        .select(
          "id, journal_date, session_notes, trading_focus, mistakes, lessons"
        )
        .single();

      if (saveError) throw saveError;

      const saved = data as JournalEntry;
      setEntryId(saved.id);
      setStatus("Journal saved to Supabase successfully.");
    } catch (saveFailure) {
      console.error("Journal save failed:", saveFailure);
      setError(
        saveFailure instanceof Error
          ? saveFailure.message
          : "Journal save failed."
      );
    } finally {
      setSaving(false);
    }
  }

  const hasContent = Boolean(
    notes.trim() || focus.trim() || mistakes.trim() || lessons.trim()
  );

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-white">
      <div className="windows mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-3xl font-bold">Trading Journal</h1>
            <p className="mt-1 text-slate-400">
              Review your session, document mistakes, and reinforce your trading
              process.
            </p>
          </div>

          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Journal Date
            </span>
            <input
              type="date"
              value={journalDate}
              onChange={(event) => {
  setLoading(true);
  setStatus("");
  setError("");
  setJournalDate(event.target.value);
}}
              className="mt-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-white outline-none focus:border-emerald-500"
            />
          </label>
        </div>

        <JournalTrades date={journalDate} />

        {loading ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-sm text-slate-400">
            Loading journal...
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <JournalCard
                title="Session Notes"
                description="Record what happened during this trading session."
                value={notes}
                onChange={setNotes}
                placeholder="Market conditions, trades taken, observations..."
              />

              <JournalCard
                title="Trading Focus"
                description="What was your primary focus for the session?"
                value={focus}
                onChange={setFocus}
                placeholder="Patience, entries, risk management, execution..."
              />

              <JournalCard
                title="Mistakes"
                description="Document execution or discipline mistakes."
                value={mistakes}
                onChange={setMistakes}
                placeholder="Overtrading, late entries, moving stops..."
              />

              <JournalCard
                title="Lessons & Improvements"
                description="Define what you want to improve next session."
                value={lessons}
                onChange={setLessons}
                placeholder="What worked? What should change next session?"
              />
            </div>

            <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-semibold">Daily Review</h2>
                  <p className="mt-1 text-sm text-slate-400">
                    {entryId
                      ? "This date already has a saved cloud journal. Saving again updates it."
                      : "This date does not have a saved cloud journal yet."}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={saveJournal}
                  disabled={saving || !hasContent}
                  className="rounded-lg bg-emerald-400 px-5 py-2.5 font-semibold text-slate-950 hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {saving ? "Saving..." : entryId ? "Update Journal" : "Save Journal"}
                </button>
              </div>

              {status && (
                <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">
                  {status}
                </div>
              )}

              {error && (
                <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
                  {error}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}

function JournalCard({
  title,
  description,
  value,
  onChange,
  placeholder,
}: {
  title: string;
  description: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-slate-400">{description}</p>

      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        rows={7}
        className="mt-4 w-full resize-none rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm text-white outline-none placeholder:text-slate-600 focus:border-emerald-500"
      />
    </section>
  );
}
