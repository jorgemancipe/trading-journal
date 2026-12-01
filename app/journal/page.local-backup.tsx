"use client";

import { useState } from "react";

export default function JournalPage() {
  const [notes, setNotes] = useState("");
  const [focus, setFocus] = useState("");
  const [mistakes, setMistakes] = useState("");
  const [lessons, setLessons] = useState("");

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-white">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Trading Journal</h1>

          <p className="mt-1 text-slate-400">
            Review your session, document mistakes, and reinforce your trading process.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <JournalCard
            title="Session Notes"
            description="Record what happened during today's trading session."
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
            placeholder="What worked? What should change tomorrow?"
          />
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-semibold">Daily Review</h2>

              <p className="mt-1 text-sm text-slate-400">
                Journal persistence will be connected to your user account later.
              </p>
            </div>

            <button
              type="button"
              disabled
              className="rounded-lg bg-emerald-400 px-5 py-2.5 font-semibold text-slate-950 opacity-50"
            >
              Save Journal
            </button>
          </div>
        </div>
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

      <p className="mt-1 text-sm text-slate-400">
        {description}
      </p>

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