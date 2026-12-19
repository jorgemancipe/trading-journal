"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_COMMISSION,
  loadCommissionSettings,
  saveCommissionSettings,
  type CommissionSettings,
} from "../../lib/commissionSettings";

export default function CommissionPanel() {
  const [form, setForm] = useState({ perShare: "0", perContract: "0", perOrder: "0" });
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    loadCommissionSettings()
      .then((settings) => {
        if (cancelled) return;
        setForm({
          perShare: String(settings.perShare),
          perContract: String(settings.perContract),
          perOrder: String(settings.perOrder),
        });
      })
      .catch(() => {
        if (!cancelled) setError("Could not load your commission settings.");
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  function parse(value: string): number | null {
    const trimmed = value.trim();
    if (trimmed === "") return 0;
    const result = Number(trimmed);
    return Number.isFinite(result) && result >= 0 ? result : null;
  }

  async function save(settings: CommissionSettings) {
    setSaving(true);
    setStatus("");
    setError("");

    try {
      await saveCommissionSettings(settings);
      setForm({
        perShare: String(settings.perShare),
        perContract: String(settings.perContract),
        perOrder: String(settings.perOrder),
      });
      setStatus("Commission settings saved.");
    } catch {
      setError("Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function handleSave() {
    const perShare = parse(form.perShare);
    const perContract = parse(form.perContract);
    const perOrder = parse(form.perOrder);

    if (perShare === null || perContract === null || perOrder === null) {
      setError("Enter amounts of 0 or more, for example 0.005.");
      return;
    }

    void save({ perShare, perContract, perOrder });
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
      <h2 className="text-xl font-semibold">Commissions &amp; Fees</h2>
      <p className="mt-1 text-sm text-slate-400">
        Used when an imported file has no commission of its own (DAS exports
        don&apos;t). Leave both at $0 if your broker charges no commission,
        such as Schwab online stock trades (Schwab charges $0.65 per option contract). Changes apply to future imports
        only; trades already saved are not changed.
      </p>

      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
        <Field
          id="commission-per-share"
          label="Stocks: per share ($)"
          hint="Example: 0.005 means half a cent per share."
          value={form.perShare}
          disabled={!loaded || saving}
          onChange={(value) => setForm((f) => ({ ...f, perShare: value }))}
        />
        <Field
          id="commission-per-contract"
          label="Options: per contract ($)"
          hint="Example: 0.65 is Schwab's standard option fee."
          value={form.perContract}
          disabled={!loaded || saving}
          onChange={(value) => setForm((f) => ({ ...f, perContract: value }))}
        />
        <Field
          id="commission-per-order"
          label="Fee per order ($)"
          hint="A flat amount charged on every buy or sell order."
          value={form.perOrder}
          disabled={!loaded || saving}
          onChange={(value) => setForm((f) => ({ ...f, perOrder: value }))}
        />
      </div>

      <div className="mt-5 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={handleSave}
          disabled={!loaded || saving}
          className="rounded-xl bg-emerald-500 px-5 py-3 font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? "Saving..." : "Save Commission Settings"}
        </button>
        <button
          type="button"
          onClick={() => void save(DEFAULT_COMMISSION)}
          disabled={!loaded || saving}
          className="rounded-xl border border-slate-700 px-5 py-3 font-semibold text-slate-300 transition hover:border-slate-500 disabled:opacity-60"
        >
          Reset to $0
        </button>
      </div>

      {status && (
        <div
          role="status"
          className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-300"
        >
          {status}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300"
        >
          {error}
        </div>
      )}
    </section>
  );
}

function Field({
  id,
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-4">
      <label htmlFor={id} className="font-semibold text-slate-100">
        {label}
      </label>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min="0"
        step="0.0001"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="mt-3 w-full rounded-lg border border-slate-700 bg-slate-900 p-3 text-white disabled:opacity-60"
      />
    </div>
  );
}
