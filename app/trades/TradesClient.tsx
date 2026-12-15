"use client";

import {
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import {
  useTrades,
  type Trade,
} from "../context/TradesContext";

const STRATEGY_PRESETS = [
  "ORB (Opening Range Breakout)",
  "VWAP Reversion/Trend",
  "9 EMA Pullback",
  "Premarket Levels (PMH/PML)",
  "Yesterday Levels (YH/YL/Close)",
  "Camarilla Levels",
  "Volume Confirmation",
  "Level 2 Confirmation",
  "Breakout",
  "Reversal",
  "Trend Continuation",
  "Scalp",
  "Custom…",
] as const;

type StrategyPreset =
  (typeof STRATEGY_PRESETS)[number];

type ManualTradeForm = {
  date: string;
  symbol: string;
  broker: string;
  account: string;
  side: "Buy" | "Sell";
  quantity: number;
  entry: number;
  exit: number;
  stop: number;
  target: number;
  risk: number;
  strategyPreset: StrategyPreset;
  customStrategy: string;
  notes: string;
  screenshotUrl: string;
};

function todayLocal(): string {
  const d = new Date();

  const yyyy = d.getFullYear();

  const mm = String(
    d.getMonth() + 1
  ).padStart(2, "0");

  const dd = String(
    d.getDate()
  ).padStart(2, "0");

  return `${yyyy}-${mm}-${dd}`;
}

function n(value: unknown): number {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return 0;
  }

  const result = Number(value);

  return Number.isFinite(result)
    ? result
    : 0;
}

function validDate(value: string): boolean {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const date = new Date(
    `${value}T12:00:00`
  );

  return (
    !Number.isNaN(date.getTime()) &&
    date.getFullYear() ===
      Number(value.slice(0, 4)) &&
    date.getMonth() + 1 ===
      Number(value.slice(5, 7)) &&
    date.getDate() ===
      Number(value.slice(8, 10))
  );
}

function initialForm(): ManualTradeForm {
  return {
    date: todayLocal(),
    symbol: "",
    broker: "Manual",
    account: "DEFAULT",
    side: "Buy",
    quantity: 0,
    entry: 0,
    exit: 0,
    stop: 0,
    target: 0,
    risk: 0,
    strategyPreset: STRATEGY_PRESETS[0],
    customStrategy: "",
    notes: "",
    screenshotUrl: "",
  };
}

export default function TradesClient() {
  const {
    addTrades,
    storageLoaded,
    syncing,
  } = useTrades();

  const [form, setForm] =
    useState<ManualTradeForm>(
      initialForm
    );

  const [saving, setSaving] =
    useState(false);

  const [saveMessage, setSaveMessage] =
    useState("");

  const [saveError, setSaveError] =
    useState(false);

  const submittingRef = useRef(false);

  const isCustom =
    form.strategyPreset === "Custom…";

  const calculated = useMemo(() => {
    const qty = n(form.quantity);
    const entry = n(form.entry);
    const exit = n(form.exit);
    const stop = n(form.stop);
    const target = n(form.target);

    const profit =
      form.side === "Buy"
        ? (exit - entry) * qty
        : (entry - exit) * qty;

    const autoRisk =
      stop > 0 &&
      entry > 0 &&
      qty > 0
        ? Math.abs(entry - stop) * qty
        : n(form.risk);

    const reward =
      target > 0 &&
      entry > 0 &&
      qty > 0
        ? form.side === "Buy"
          ? Math.max(
              0,
              target - entry
            ) * qty
          : Math.max(
              0,
              entry - target
            ) * qty
        : 0;

    const rMultiple =
      autoRisk > 0
        ? profit / autoRisk
        : 0;

    const rewardRisk =
      autoRisk > 0 && reward > 0
        ? reward / autoRisk
        : 0;

    return {
      profit,
      risk: autoRisk,
      reward,
      rMultiple,
      rewardRisk,
    };
  }, [form]);

  function resetForm() {
    if (submittingRef.current) {
      return;
    }

    setForm((previous) => ({
      ...previous,
      symbol: "",
      quantity: 0,
      entry: 0,
      exit: 0,
      stop: 0,
      target: 0,
      risk: 0,
      customStrategy: "",
      notes: "",
      screenshotUrl: "",
    }));

    setSaveMessage("");
    setSaveError(false);
  }

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (
      submittingRef.current ||
      saving ||
      syncing
    ) {
      return;
    }

    if (!storageLoaded) {
      setSaveError(true);

      setSaveMessage(
        "EdgeLog is still loading. Please wait before saving."
      );

      return;
    }

    const symbol =
      form.symbol.trim().toUpperCase();

    if (!validDate(form.date)) {
      setSaveError(true);
      setSaveMessage(
        "Please enter a valid trading date."
      );
      return;
    }

    if (!symbol) {
      setSaveError(true);
      setSaveMessage(
        "Symbol is required."
      );
      return;
    }

    if (
      !Number.isFinite(form.quantity) ||
      !Number.isInteger(form.quantity) ||
      form.quantity <= 0
    ) {
      setSaveError(true);
      setSaveMessage(
        "Quantity must be a positive whole number."
      );
      return;
    }

    if (
      !Number.isFinite(form.entry) ||
      form.entry <= 0
    ) {
      setSaveError(true);
      setSaveMessage(
        "Entry price must be greater than 0."
      );
      return;
    }

    if (
      !Number.isFinite(form.exit) ||
      form.exit <= 0
    ) {
      setSaveError(true);
      setSaveMessage(
        "Exit price must be greater than 0."
      );
      return;
    }

    if (
      !Number.isFinite(form.stop) ||
      form.stop < 0 ||
      !Number.isFinite(form.target) ||
      form.target < 0 ||
      !Number.isFinite(form.risk) ||
      form.risk < 0
    ) {
      setSaveError(true);
      setSaveMessage(
        "Stop, target, and risk must contain valid nonnegative numbers."
      );
      return;
    }

    if (
      form.stop > 0 &&
      (
        (form.side === "Buy" &&
          form.stop >= form.entry) ||
        (form.side === "Sell" &&
          form.stop <= form.entry)
      )
    ) {
      setSaveError(true);
      setSaveMessage(
        "For a long trade, the stop must be below entry. For a short trade, the stop must be above entry."
      );
      return;
    }

    if (
      !Number.isFinite(calculated.risk) ||
      calculated.risk <= 0
    ) {
      setSaveError(true);

      setSaveMessage(
        "Risk must be greater than 0. Enter manual risk or a valid stop price."
      );

      return;
    }

    const strategy = isCustom
      ? form.customStrategy.trim() ||
        "Custom"
      : form.strategyPreset;

    const trade: Trade = {
      id: crypto.randomUUID(),

      date: `${form.date}T00:00:00`,

      symbol,

      side: form.side,

      direction:
        form.side === "Buy"
          ? "Long"
          : "Short",

      quantity: n(form.quantity),

      entry: n(form.entry),

      exit: n(form.exit),

      stop:
        form.stop > 0
          ? n(form.stop)
          : undefined,

      target:
        form.target > 0
          ? n(form.target)
          : undefined,

      strategy,

      profit: Number(
        calculated.profit.toFixed(2)
      ),

      grossProfit: Number(
        calculated.profit.toFixed(2)
      ),

      risk: Number(
        calculated.risk.toFixed(2)
      ),

      broker:
        form.broker.trim() ||
        "Manual",

      account:
        form.account.trim() ||
        "DEFAULT",

      notes: form.notes,

      screenshotUrl:
        form.screenshotUrl,

      source: "MANUAL_ENTRY",

      open: false,
    };

    submittingRef.current = true;

    setSaving(true);
    setSaveError(false);
    setSaveMessage(
      "Saving trade to Supabase..."
    );

    try {
      const result =
        await addTrades([trade]);

      if (!result.success) {
        setSaveError(true);

        setSaveMessage(
          `Trade was not confirmed as saved: ${
            result.error ||
            "Unknown error"
          }. Check Supabase before retrying.`
        );

        return;
      }

      if (result.added !== 1) {
        setSaveError(true);

        setSaveMessage(
          "No new trade was added. Please check Trade History before trying again."
        );

        return;
      }

      setSaveError(false);

      setSaveMessage(
        "Manual trade successfully saved to Supabase."
      );

      setForm((previous) => ({
        ...previous,
        symbol: "",
        quantity: 0,
        entry: 0,
        exit: 0,
        stop: 0,
        target: 0,
        risk: 0,
        customStrategy: "",
        notes: "",
        screenshotUrl: "",
      }));
    } catch (error) {
      console.error(
        "Manual trade saving failed:",
        error
      );

      setSaveError(true);

      setSaveMessage(
        "Unable to confirm the save. Check Supabase before retrying."
      );
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  }

  const saveDisabled =
    saving ||
    syncing ||
    !storageLoaded;

  return (
    <div className="bg-slate-900 border border-slate-800 text-white p-6 rounded-xl space-y-6">
      <div>
        <h2 className="text-xl font-bold">
          Manual Trade Entry
        </h2>

        <p className="text-sm text-gray-400 mt-1">
          Add trades manually for testing,
          journaling, or broker corrections.
        </p>

        <p className="mt-2 text-xs text-emerald-400">
          Confirmed cloud saving enabled.
        </p>
      </div>

      <form
        onSubmit={(event) => {
          void submit(event);
        }}
        className="space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Field label="Date">
            <input
              type="date"
              value={form.date}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  date: event.target.value,
                }))
              }
              className="input"
              required
            />
          </Field>

          <Field label="Symbol">
            <input
              placeholder="AAPL, TSLA, AMDL"
              value={form.symbol}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  symbol: event.target.value,
                }))
              }
              className="input uppercase"
              required
            />
          </Field>

          <Field label="Broker">
            <input
              value={form.broker}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  broker: event.target.value,
                }))
              }
              className="input"
              placeholder="DAS, IBKR, Schwab, Manual"
            />
          </Field>

          <Field label="Account">
            <input
              value={form.account}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  account: event.target.value,
                }))
              }
              className="input"
              placeholder="DEFAULT"
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          <Field label="Direction">
            <select
              value={form.side}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  side: event.target.value as
                    | "Buy"
                    | "Sell",
                }))
              }
              className="input"
            >
              <option value="Buy">
                Long / Buy
              </option>

              <option value="Sell">
                Short / Sell
              </option>
            </select>
          </Field>

          <Field label="Quantity">
            <input
              type="number"
              value={form.quantity}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  quantity: Number(
                    event.target.value
                  ),
                }))
              }
              className="input"
              min="1"
              step="1"
              required
            />
          </Field>

          <Field label="Entry">
            <input
              type="number"
              value={form.entry}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  entry: Number(
                    event.target.value
                  ),
                }))
              }
              className="input"
              min="0.0001"
              step="0.0001"
              required
            />
          </Field>

          <Field label="Exit">
            <input
              type="number"
              value={form.exit}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  exit: Number(
                    event.target.value
                  ),
                }))
              }
              className="input"
              min="0.0001"
              step="0.0001"
              required
            />
          </Field>

          <Field label="Manual Risk">
            <input
              type="number"
              value={form.risk}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  risk: Number(
                    event.target.value
                  ),
                }))
              }
              className="input"
              min="0"
              step="0.01"
              placeholder="Optional if stop is used"
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Field label="Stop">
            <input
              type="number"
              value={form.stop}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  stop: Number(
                    event.target.value
                  ),
                }))
              }
              className="input"
              min="0"
              step="0.0001"
              placeholder="Optional"
            />
          </Field>

          <Field label="Target">
            <input
              type="number"
              value={form.target}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  target: Number(
                    event.target.value
                  ),
                }))
              }
              className="input"
              min="0"
              step="0.0001"
              placeholder="Optional"
            />
          </Field>

          <Field label="Strategy">
            <select
              value={form.strategyPreset}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  strategyPreset:
                    event.target.value as StrategyPreset,
                }))
              }
              className="input"
            >
              {STRATEGY_PRESETS.map(
                (strategy) => (
                  <option
                    key={strategy}
                    value={strategy}
                  >
                    {strategy}
                  </option>
                )
              )}
            </select>
          </Field>

          {isCustom ? (
            <Field label="Custom Strategy">
              <input
                value={form.customStrategy}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    customStrategy:
                      event.target.value,
                  }))
                }
                className="input"
                placeholder="My setup name"
              />
            </Field>
          ) : (
            <div className="bg-slate-800 rounded-lg p-3 flex items-end text-sm text-gray-400">
              Preset strategy selected
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Notes">
            <textarea
              value={form.notes}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  notes: event.target.value,
                }))
              }
              className="input min-h-[90px]"
              placeholder="What was the setup? What did you do well? What should improve?"
            />
          </Field>

          <Field label="Screenshot URL">
            <input
              value={form.screenshotUrl}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  screenshotUrl:
                    event.target.value,
                }))
              }
              className="input"
              placeholder="Optional chart screenshot link"
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <PreviewMetric
            label="Estimated P&L"
            value={calculated.profit.toFixed(2)}
            positive={
              calculated.profit >= 0
            }
          />

          <PreviewMetric
            label="Risk"
            value={calculated.risk.toFixed(2)}
            positive={
              calculated.risk > 0
            }
          />

          <PreviewMetric
            label="R-Multiple"
            value={calculated.rMultiple.toFixed(2)}
            positive={
              calculated.rMultiple >= 0
            }
          />

          <PreviewMetric
            label="Reward"
            value={calculated.reward.toFixed(2)}
            positive={
              calculated.reward >= 0
            }
          />

          <PreviewMetric
            label="Reward/Risk"
            value={calculated.rewardRisk.toFixed(2)}
            positive={
              calculated.rewardRisk >= 1
            }
          />
        </div>

        {saveMessage && (
          <div
            role="status"
            aria-live="polite"
            className={[
              "rounded-lg border p-4 text-sm",
              saveError
                ? "border-red-500/40 bg-red-500/10 text-red-300"
                : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
            ].join(" ")}
          >
            {saveMessage}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={saveDisabled}
            className="bg-green-600 hover:bg-green-700 px-5 py-3 rounded font-bold disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {saving || syncing
              ? "Saving..."
              : !storageLoaded
                ? "Loading..."
                : "Add Manual Trade"}
          </button>

          <button
            type="button"
            onClick={resetForm}
            disabled={saving || syncing}
            className="bg-slate-700 hover:bg-slate-600 px-5 py-3 rounded font-bold disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Reset Form
          </button>
        </div>
      </form>

      <style jsx>{`
        .input {
          width: 100%;
          background: rgb(30 41 59);
          border: 1px solid rgb(51 65 85);
          color: white;
          border-radius: 0.5rem;
          padding: 0.6rem 0.75rem;
          outline: none;
        }

        .input:focus {
          border-color: rgb(34 197 94);
        }

        .input::placeholder {
          color: rgb(148 163 184);
        }
      `}</style>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <div className="text-sm text-gray-400 mb-1">
        {label}
      </div>

      {children}
    </label>
  );
}

function PreviewMetric({
  label,
  value,
  positive,
}: {
  label: string;
  value: string;
  positive: boolean;
}) {
  return (
    <div className="bg-slate-800 p-4 rounded-xl">
      <div className="text-xs text-gray-400">
        {label}
      </div>

      <div
        className={`text-xl font-bold ${
          positive
            ? "text-green-400"
            : "text-red-400"
        }`}
      >
        {value}
      </div>
    </div>
  );
}