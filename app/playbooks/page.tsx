"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTrades } from "../context/TradesContext";
import { createClient } from "../../lib/supabase/client";

type Playbook = {
  id: string;
  name: string;
  description: string;
  rules: string;
};

type PlaybookForm = {
  id: string | null;
  name: string;
  description: string;
  rules: string;
};

const EMPTY_FORM: PlaybookForm = {
  id: null,
  name: "",
  description: "",
  rules: "",
};

const STARTER_PLAYBOOKS = [
  {
    name: "ORB",
    description: "Opening Range Breakout",
    rules: "Trade a confirmed break of the opening range with volume and disciplined risk.",
  },
  {
    name: "Momentum",
    description: "Momentum continuation",
    rules: "Focus on strong relative volume, clean continuation, and controlled entries.",
  },
  {
    name: "VWAP Reversion",
    description: "VWAP mean-reversion setup",
    rules: "Look for extended price action returning toward VWAP with confirmation.",
  },
];

export default function PlaybooksPage() {
  const { trades } = useTrades();
  const [playbooks, setPlaybooks] = useState<Playbook[]>([]);
  const [selectedPlaybook, setSelectedPlaybook] = useState("ALL");
  const [form, setForm] = useState<PlaybookForm>(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  function n(value: unknown) {
    const result = Number(value);
    return Number.isFinite(result) ? result : 0;
  }

  // Reads playbooks from Supabase. State updates happen only after the
  // first await, so this is safe to call from the initial-load effect.
  const fetchPlaybooks = useCallback(async () => {
    try {
      const supabase = createClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        throw userError || new Error("No authenticated user was found.");
      }

      const { data, error: loadError } = await supabase
        .from("playbooks")
        .select("id, name, description, rules")
        .order("name", { ascending: true });

      if (loadError) throw loadError;

      setPlaybooks(
        (data || []).map((row) => ({
          id: row.id,
          name: row.name,
          description: row.description || "",
          rules: row.rules || "",
        }))
      );
      setStatus(`Loaded ${data?.length || 0} cloud playbook(s).`);
    } catch (loadFailure) {
      console.error("Playbook load failed:", loadFailure);
      setError(
        loadFailure instanceof Error
          ? loadFailure.message
          : "Playbook load failed."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  // Reload with the spinner shown (used after save/delete).
  const loadPlaybooks = useCallback(async () => {
    setLoading(true);
    setError("");
    await fetchPlaybooks();
  }, [fetchPlaybooks]);

  useEffect(() => {
    let cancelled = false;

    async function initialLoad() {
      await Promise.resolve();
      if (!cancelled) await fetchPlaybooks();
    }

    void initialLoad();

    return () => {
      cancelled = true;
    };
  }, [fetchPlaybooks]);

  const strategyNames = useMemo(() => {
    const names = new Set<string>();

    STARTER_PLAYBOOKS.forEach((item) => names.add(item.name));
    playbooks.forEach((item) => names.add(item.name));

    trades.forEach((trade) => {
      const strategy = String(trade.strategy || "").trim();
      if (strategy && strategy.toUpperCase() !== "IMPORT") {
        names.add(strategy);
      }
    });

    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [trades, playbooks]);

  const stats = useMemo(() => {
    return strategyNames.map((strategy) => {
      const matchingTrades = trades.filter(
        (trade) =>
          String(trade.strategy || "").trim().toLowerCase() ===
          strategy.toLowerCase()
      );

      let pnl = 0;
      let wins = 0;
      let losses = 0;

      matchingTrades.forEach((trade) => {
        const profit = n(trade.profit);
        pnl += profit;
        if (profit > 0) wins += 1;
        if (profit < 0) losses += 1;
      });

      const total = matchingTrades.length;
      return {
        strategy,
        total,
        wins,
        losses,
        pnl,
        winRate: total > 0 ? (wins / total) * 100 : 0,
      };
    });
  }, [trades, strategyNames]);

  const visibleStats =
    selectedPlaybook === "ALL"
      ? stats
      : stats.filter((item) => item.strategy === selectedPlaybook);

  function storedPlaybook(strategy: string) {
    return playbooks.find(
      (item) => item.name.toLowerCase() === strategy.toLowerCase()
    );
  }

  function starterPlaybook(strategy: string) {
    return STARTER_PLAYBOOKS.find(
      (item) => item.name.toLowerCase() === strategy.toLowerCase()
    );
  }

  function startNewPlaybook() {
    setForm(EMPTY_FORM);
    setError("");
    setStatus("Creating a new playbook.");
  }

  function editPlaybook(strategy: string) {
    const stored = storedPlaybook(strategy);
    const starter = starterPlaybook(strategy);

    setForm({
      id: stored?.id || null,
      name: stored?.name || strategy,
      description: stored?.description || starter?.description || "",
      rules: stored?.rules || starter?.rules || "",
    });
    setError("");
    setStatus(`Editing ${strategy}.`);
  }

  async function savePlaybook() {
    const name = form.name.trim();
    if (!name) {
      setError("Playbook name is required.");
      return;
    }

    setSaving(true);
    setError("");
    setStatus("");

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
        .from("playbooks")
        .upsert(
          {
            user_id: user.id,
            name,
            description: form.description.trim(),
            rules: form.rules.trim(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id,name" }
        )
        .select("id, name, description, rules")
        .single();

      if (saveError) throw saveError;

      setForm({
        id: data.id,
        name: data.name,
        description: data.description || "",
        rules: data.rules || "",
      });
      setStatus("Playbook saved to Supabase successfully.");
      await loadPlaybooks();
    } catch (saveFailure) {
      console.error("Playbook save failed:", saveFailure);
      setError(
        saveFailure instanceof Error
          ? saveFailure.message
          : "Playbook save failed."
      );
    } finally {
      setSaving(false);
    }
  }

  async function deletePlaybook() {
    if (!form.id) {
      setError("Select a saved playbook before deleting.");
      return;
    }

    if (!confirm(`Delete playbook "${form.name}"?`)) return;

    setSaving(true);
    setError("");

    try {
      const supabase = createClient();
      const { error: deleteError } = await supabase
        .from("playbooks")
        .delete()
        .eq("id", form.id);

      if (deleteError) throw deleteError;

      setForm(EMPTY_FORM);
      setStatus("Playbook deleted successfully.");
      await loadPlaybooks();
    } catch (deleteFailure) {
      console.error("Playbook delete failed:", deleteFailure);
      setError(
        deleteFailure instanceof Error
          ? deleteFailure.message
          : "Playbook delete failed."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-white">
      <div className="windows mx-auto max-w-7xl space-y-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-3xl font-bold">Playbooks</h1>
            <p className="mt-1 text-slate-400">
              Define your setups, save rules in the cloud, and measure strategy performance.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <select
              value={selectedPlaybook}
              onChange={(event) => setSelectedPlaybook(event.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-white outline-none focus:border-emerald-500"
            >
              <option value="ALL">All Playbooks</option>
              {strategyNames.map((strategy) => (
                <option key={strategy} value={strategy}>
                  {strategy}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={startNewPlaybook}
              className="rounded-xl bg-emerald-400 px-5 py-3 font-semibold text-slate-950 hover:bg-emerald-300"
            >
              New Playbook
            </button>
          </div>
        </div>

        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleStats.map((item) => {
            const stored = storedPlaybook(item.strategy);
            const starter = starterPlaybook(item.strategy);
            const description =
              stored?.description || starter?.description || "Custom strategy";
            const rules =
              stored?.rules ||
              starter?.rules ||
              "Add entry, exit, confirmation, and risk-management rules.";

            return (
              <article
                key={item.strategy}
                className="rounded-2xl border border-slate-800 bg-slate-900 p-5"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold">{item.strategy}</h2>
                    <p className="mt-1 text-sm text-slate-400">{description}</p>
                  </div>
                  <span className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-300">
                    {item.total} Trades
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3">
                  <Metric
                    label="Net P&L"
                    value={`${item.pnl >= 0 ? "+" : ""}${item.pnl.toFixed(2)}`}
                    color={item.pnl >= 0 ? "text-emerald-400" : "text-red-400"}
                  />
                  <Metric
                    label="Win Rate"
                    value={`${item.winRate.toFixed(1)}%`}
                    color="text-sky-400"
                  />
                  <Metric label="Wins" value={String(item.wins)} color="text-emerald-400" />
                  <Metric label="Losses" value={String(item.losses)} color="text-red-400" />
                </div>

                <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950 p-4">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Playbook Rules
                  </div>
                  <p className="mt-2 text-sm leading-6 text-slate-300">{rules}</p>
                </div>

                <button
                  type="button"
                  onClick={() => editPlaybook(item.strategy)}
                  className="mt-4 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-700"
                >
                  {stored ? "Edit Playbook" : "Save / Customize"}
                </button>
              </article>
            );
          })}
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <div>
            <h2 className="text-xl font-semibold">
              {form.id ? "Edit Cloud Playbook" : "Playbook Editor"}
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Save a strategy definition to your authenticated EdgeLog account.
            </p>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
            <label>
              <span className="text-sm font-medium">Playbook Name</span>
              <input
                value={form.name}
                onChange={(event) =>
                  setForm((current) => ({ ...current, name: event.target.value }))
                }
                placeholder="Example: ORB"
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none focus:border-emerald-500"
              />
            </label>

            <label>
              <span className="text-sm font-medium">Description</span>
              <input
                value={form.description}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
                placeholder="Short setup description"
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none focus:border-emerald-500"
              />
            </label>
          </div>

          <label className="mt-5 block">
            <span className="text-sm font-medium">Rules</span>
            <textarea
              rows={7}
              value={form.rules}
              onChange={(event) =>
                setForm((current) => ({ ...current, rules: event.target.value }))
              }
              placeholder="Entry criteria, confirmations, stops, targets, invalidation, risk rules..."
              className="mt-2 w-full resize-none rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm text-white outline-none focus:border-emerald-500"
            />
          </label>

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={savePlaybook}
              disabled={saving || !form.name.trim()}
              className="rounded-xl bg-emerald-400 px-5 py-3 font-semibold text-slate-950 hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? "Saving..." : form.id ? "Update Playbook" : "Save Playbook"}
            </button>

            {form.id && (
              <button
                type="button"
                onClick={deletePlaybook}
                disabled={saving}
                className="rounded-xl border border-red-500/40 bg-red-500/10 px-5 py-3 font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-40"
              >
                Delete Playbook
              </button>
            )}
          </div>

          {loading && <p className="mt-4 text-sm text-slate-500">Loading playbooks...</p>}

          {status && !loading && (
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
      </div>
    </main>
  );
}

function Metric({
  label,
  value,
  color = "text-white",
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-1 text-lg font-bold ${color}`}>{value}</div>
    </div>
  );
}
