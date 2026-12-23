"use client";

import { useEffect, useMemo, useState } from "react";
import { REVIEW_GRADES, useTrades, type Trade } from "../context/TradesContext";
import { createClient } from "../../lib/supabase/client";
import { riskFromStop, tradeRisk } from "../../lib/risk";
import { useDefaultRisk } from "../../lib/useDefaultRisk";

/**
 * Review a trade: its setup (strategy / playbook), a grade (A+ to D) and
 * notes. Saves only these fields; prices, quantities and P&L never change.
 */

// Strategy names that mean "not reviewed yet".
const PLACEHOLDER_STRATEGIES = new Set(["", "IMPORT", "UNSPECIFIED"]);

export function setupLabel(strategy: string | undefined) {
  const value = String(strategy || "").trim();
  return PLACEHOLDER_STRATEGIES.has(value.toUpperCase()) ? "" : value;
}

export const GRADE_STYLES: Record<string, string> = {
  "A+": "border-emerald-400 bg-emerald-500/25 text-emerald-200",
  A: "border-emerald-500/70 bg-emerald-500/15 text-emerald-300",
  B: "border-sky-500/70 bg-sky-500/15 text-sky-300",
  C: "border-amber-500/70 bg-amber-500/15 text-amber-300",
  D: "border-red-500/70 bg-red-500/15 text-red-300",
};

export function GradeBadge({ grade }: { grade?: string }) {
  if (!grade) return null;
  return (
    <span
      className={`inline-flex min-w-[2rem] justify-center rounded-md border px-1.5 py-0.5 text-xs font-bold ${
        GRADE_STYLES[grade] || "border-slate-600 text-slate-300"
      }`}
    >
      {grade}
    </span>
  );
}

// Playbook names, loaded once per page visit.
let playbookCache: Promise<string[]> | null = null;
function loadPlaybookNames(): Promise<string[]> {
  if (!playbookCache) {
    playbookCache = (async () => {
      try {
        const supabase = createClient();
        const { data } = await supabase.from("playbooks").select("name").order("name");
        return (data || []).map((row: { name: string }) => row.name).filter(Boolean);
      } catch {
        return [];
      }
    })();
  }
  return playbookCache;
}

export default function TradeReview({ trade }: { trade: Trade }) {
  const { allTrades: trades, reviewTrade } = useTrades();
  const [strategy, setStrategy] = useState(setupLabel(trade.strategy));
  const [grade, setGrade] = useState(trade.grade || "");
  const [notes, setNotes] = useState(trade.notes || "");
  const savedStop = trade.stop && trade.stop > 0 ? String(trade.stop) : "";
  const [stopText, setStopText] = useState(savedStop);
  const defaultRisk = useDefaultRisk();
  const [playbooks, setPlaybooks] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; good: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    void loadPlaybookNames().then((names) => {
      if (active) setPlaybooks(names);
    });
    return () => {
      active = false;
    };
  }, []);

  // Suggestions: playbooks first, then setups already used on other trades.
  const suggestions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const name of [...playbooks, ...trades.map((item) => setupLabel(item.strategy))]) {
      const key = name.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      list.push(name.trim());
    }
    return list;
  }, [playbooks, trades]);

  const stopValue = stopText.trim() === "" ? null : Number(stopText);
  const stopInvalid =
    stopValue !== null && (!Number.isFinite(stopValue) || stopValue <= 0 || stopValue === Number(trade.entry));
  const stopChanged = stopText.trim() !== savedStop;

  // Risk preview: from the stop being typed, else the trade's saved risk, else the default.
  const preview =
    stopValue !== null && !stopInvalid
      ? { risk: riskFromStop(trade, stopValue), source: "stop" as const }
      : stopChanged && stopValue === null
        ? { ...tradeRisk({ ...trade, risk: 0 }, defaultRisk) }
        : tradeRisk(trade, defaultRisk);
  const previewR = preview.risk > 0 ? (Number(trade.profit) || 0) / preview.risk : null;

  const changed =
    strategy.trim() !== setupLabel(trade.strategy) ||
    grade !== (trade.grade || "") ||
    notes.trim() !== (trade.notes || "").trim() ||
    stopChanged;

  async function save() {
    setSaving(true);
    setMessage(null);
    if (stopInvalid) {
      setSaving(false);
      setMessage({ text: "The stop must be a price above 0 and different from the entry.", good: false });
      return;
    }
    const result = await reviewTrade(String(trade.id), {
      strategy,
      grade,
      notes,
      ...(stopChanged ? { stop: stopValue } : {}),
    });
    setSaving(false);

    if (!result.success) {
      setMessage({ text: result.error || "Review could not be saved.", good: false });
    } else if (result.gradeNotSaved) {
      setMessage({
        text: "Setup and notes saved. The grade needs a one-time database update (supabase/trades_grade.sql) before it can be saved.",
        good: false,
      });
    } else {
      setMessage({ text: "Review saved.", good: true });
    }
  }

  const listId = `setups-${String(trade.id)}`;

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-4">
      <div className="mb-3 text-sm font-semibold text-slate-200">Trade review</div>

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
        <label className="block text-xs text-slate-400">
          Setup / strategy
          <input
            list={listId}
            value={strategy}
            onChange={(event) => setStrategy(event.target.value)}
            placeholder="Pick a playbook or type a setup (e.g. ORB, VWAP Reversion)"
            maxLength={80}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600"
          />
          <datalist id={listId}>
            {suggestions.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>

        <div className="text-xs text-slate-400">
          Grade
          <div className="mt-1 flex gap-1.5" role="group" aria-label="Grade">
            {REVIEW_GRADES.map((value) => {
              const on = grade === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setGrade(on ? "" : value)}
                  title={on ? "Click again to clear" : `Grade ${value}`}
                  className={`min-w-[2.75rem] rounded-lg border px-2 py-2 text-sm font-bold ${
                    on ? GRADE_STYLES[value] : "border-slate-700 text-slate-400 hover:border-slate-500"
                  }`}
                >
                  {value}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-4">
        <label className="block text-xs text-slate-400">
          Stop price (optional)
          <input
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            value={stopText}
            onChange={(event) => setStopText(event.target.value)}
            placeholder={`Entry ${Number(trade.entry).toFixed(2)}`}
            className={`mt-1 block w-40 rounded-lg border bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 ${
              stopInvalid ? "border-red-500" : "border-slate-700"
            }`}
          />
        </label>
        <div className="pb-2 text-sm text-slate-400">
          {preview.risk > 0 ? (
            <>
              Risk:{" "}
              <span className="font-semibold text-slate-200">${preview.risk.toFixed(2)}</span>{" "}
              <span className="text-xs">
                ({preview.source === "stop" ? "from this stop" : preview.source === "trade" ? "saved for this trade" : "default from Settings"})
              </span>
              {previewR !== null && (
                <>
                  {" · "}Result:{" "}
                  <span className={`font-semibold ${previewR >= 0 ? "text-emerald-300" : "text-red-300"}`}>
                    {previewR >= 0 ? "+" : ""}
                    {previewR.toFixed(2)}R
                  </span>
                </>
              )}
            </>
          ) : (
            <span className="text-xs">Enter a stop, or set Risk Per Trade in Settings, to see this trade in R.</span>
          )}
        </div>
      </div>

      <label className="mt-4 block text-xs text-slate-400">
        Notes
        <textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={3}
          maxLength={4000}
          placeholder="Why you took it, what went well, what to fix next time"
          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600"
        />
      </label>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || !changed}
          className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save review"}
        </button>
        {message && (
          <span role="status" className={`text-sm ${message.good ? "text-emerald-300" : "text-amber-300"}`}>
            {message.text}
          </span>
        )}
        <span className="text-xs text-slate-500">Only the setup, grade, stop and notes are changed; prices and P&amp;L never change.</span>
      </div>
    </div>
  );
}
