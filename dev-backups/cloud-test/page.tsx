"use client";

import { useState } from "react";

import { createClient } from "../../lib/supabase/client";

type TestTrade = {
  id: string;
  user_id: string;
  trade_date: string;
  symbol: string;
  direction: string | null;
  quantity: number;
  entry: number;
  exit: number;
  profit: number;
  strategy: string | null;
  source: string | null;
};

export default function CloudTestPage() {
  const [message, setMessage] = useState(
    "Ready to test the Supabase trades table."
  );

  const [loading, setLoading] = useState(false);

  const [testTrade, setTestTrade] =
    useState<TestTrade | null>(null);

  async function insertTestTrade() {
    setLoading(true);
    setMessage("Creating test trade...");

    const supabase = createClient();

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      setMessage(
        userError?.message ||
          "No authenticated user was found."
      );

      setLoading(false);
      return;
    }

    const { data, error } = await supabase
      .from("trades")
      .insert({
        user_id: user.id,
        trade_date: new Date().toISOString(),
        symbol: "EDGELOG_TEST",
        side: "Buy",
        direction: "Long",
        quantity: 1,
        entry: 100,
        exit: 101,
        profit: 1,
        gross_profit: 1,
        fees: 0,
        commission: 0,
        risk: 1,
        strategy: "CLOUD_TEST",
        broker: "EdgeLog",
        account: "TEST",
        source: "SUPABASE_CONNECTION_TEST",
        notes: "Temporary test trade",
        is_open: false,
      })
      .select(
        "id, user_id, trade_date, symbol, direction, quantity, entry, exit, profit, strategy, source"
      )
      .single();

    if (error) {
      setMessage(`Insert failed: ${error.message}`);
      setLoading(false);
      return;
    }

    setTestTrade(data as TestTrade);
    setMessage(
      "Test trade inserted successfully."
    );
    setLoading(false);
  }

  async function readTestTrade() {
    setLoading(true);
    setMessage("Reading test trade...");

    const supabase = createClient();

    const { data, error } = await supabase
      .from("trades")
      .select(
        "id, user_id, trade_date, symbol, direction, quantity, entry, exit, profit, strategy, source"
      )
      .eq("symbol", "EDGELOG_TEST")
      .eq("source", "SUPABASE_CONNECTION_TEST")
      .order("created_at", {
        ascending: false,
      })
      .limit(1)
      .maybeSingle();

    if (error) {
      setMessage(`Read failed: ${error.message}`);
      setLoading(false);
      return;
    }

    if (!data) {
      setTestTrade(null);
      setMessage("No temporary test trade exists.");
      setLoading(false);
      return;
    }

    setTestTrade(data as TestTrade);
    setMessage(
      "Test trade read successfully. RLS allowed access to your own row."
    );
    setLoading(false);
  }

  async function deleteTestTrade() {
    if (!testTrade) {
      setMessage(
        "Read or create the test trade before deleting it."
      );
      return;
    }

    setLoading(true);
    setMessage("Deleting test trade...");

    const supabase = createClient();

    const { error } = await supabase
      .from("trades")
      .delete()
      .eq("id", testTrade.id);

    if (error) {
      setMessage(`Delete failed: ${error.message}`);
      setLoading(false);
      return;
    }

    setTestTrade(null);
    setMessage(
      "Temporary test trade deleted successfully."
    );
    setLoading(false);
  }

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-white">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="text-3xl font-bold">
            Supabase Cloud Test
          </h1>

          <p className="mt-2 text-slate-400">
            Test the cloud trades table without
            changing existing local EdgeLog trades.
          </p>
        </div>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <div
            className={[
              "rounded-xl border p-4 text-sm",
              message.includes("failed") ||
              message.includes("No authenticated")
                ? "border-red-500/30 bg-red-500/10 text-red-300"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
            ].join(" ")}
          >
            {message}
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={insertTestTrade}
              disabled={loading}
              className="rounded-xl bg-emerald-400 px-5 py-3 font-semibold text-slate-950 hover:bg-emerald-300 disabled:opacity-50"
            >
              Insert Test Trade
            </button>

            <button
              type="button"
              onClick={readTestTrade}
              disabled={loading}
              className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-5 py-3 font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
            >
              Read Test Trade
            </button>

            <button
              type="button"
              onClick={deleteTestTrade}
              disabled={loading || !testTrade}
              className="rounded-xl border border-red-500/40 bg-red-500/10 px-5 py-3 font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-50"
            >
              Delete Test Trade
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-lg font-semibold">
            Retrieved Cloud Row
          </h2>

          {testTrade ? (
            <dl className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <DataItem
                label="Trade ID"
                value={testTrade.id}
              />

              <DataItem
                label="User ID"
                value={testTrade.user_id}
              />

              <DataItem
                label="Symbol"
                value={testTrade.symbol}
              />

              <DataItem
                label="Direction"
                value={
                  testTrade.direction || "Unknown"
                }
              />

              <DataItem
                label="Quantity"
                value={String(testTrade.quantity)}
              />

              <DataItem
                label="Net P&L"
                value={String(testTrade.profit)}
              />

              <DataItem
                label="Strategy"
                value={
                  testTrade.strategy || "Unknown"
                }
              />

              <DataItem
                label="Source"
                value={
                  testTrade.source || "Unknown"
                }
              />
            </dl>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              No cloud test row is currently loaded.
            </p>
          )}
        </section>

        <section className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-5">
          <h2 className="font-semibold text-amber-300">
            Local trades remain untouched
          </h2>

          <p className="mt-2 text-sm leading-6 text-slate-400">
            This page uses only the Supabase trades
            table. The current EdgeLog localStorage
            trade list is not read, changed, or
            cleared by this test.
          </p>
        </section>
      </div>
    </main>
  );
}

function DataItem({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-4">
      <dt className="text-xs uppercase tracking-wider text-slate-500">
        {label}
      </dt>

      <dd className="mt-1 break-all text-sm font-medium text-white">
        {value}
      </dd>
    </div>
  );
}