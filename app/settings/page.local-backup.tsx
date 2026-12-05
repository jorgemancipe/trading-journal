"use client";

import { useEffect, useState } from "react";

type RiskSettings = {
  startingBalance: number;
  profitTarget: number;
  maxDD: number;
  dailyLimit: number;
  riskPerTrade: number;
};

const DEFAULT_SETTINGS: RiskSettings = {
  startingBalance: 50000,
  profitTarget: 5000,
  maxDD: -2000,
  dailyLimit: -1000,
  riskPerTrade: 100,
};

export default function SettingsPage() {
  const [settings, setSettings] = useState<RiskSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    try {
      const stored = localStorage.getItem("riskSettings");

      if (stored) {
        const parsed = JSON.parse(stored);

        setSettings({
          startingBalance: Number.isFinite(Number(parsed.startingBalance))
            ? Number(parsed.startingBalance)
            : DEFAULT_SETTINGS.startingBalance,
          profitTarget: Number.isFinite(Number(parsed.profitTarget))
            ? Number(parsed.profitTarget)
            : DEFAULT_SETTINGS.profitTarget,
          maxDD: Number.isFinite(Number(parsed.maxDD))
            ? Number(parsed.maxDD)
            : DEFAULT_SETTINGS.maxDD,
          dailyLimit: Number.isFinite(Number(parsed.dailyLimit))
            ? Number(parsed.dailyLimit)
            : DEFAULT_SETTINGS.dailyLimit,
          riskPerTrade: Number.isFinite(Number(parsed.riskPerTrade))
            ? Number(parsed.riskPerTrade)
            : DEFAULT_SETTINGS.riskPerTrade,
        });
      }
    } catch (error) {
      console.error("Failed to load settings:", error);
    } finally {
      setLoaded(true);
    }
  }, []);

  function updateSetting(field: keyof RiskSettings, value: string) {
    const numericValue = Number(value);

    setSettings((current) => ({
      ...current,
      [field]: Number.isFinite(numericValue) ? numericValue : 0,
    }));

    setSaved(false);
  }

  function saveSettings() {
    try {
      localStorage.setItem("riskSettings", JSON.stringify(settings));
      window.dispatchEvent(new Event("riskUpdated"));
      setSaved(true);

      window.setTimeout(() => {
        setSaved(false);
      }, 2500);
    } catch (error) {
      console.error("Failed to save settings:", error);
    }
  }

  function restoreDefaults() {
    if (!confirm("Restore the default risk settings?")) return;

    setSettings(DEFAULT_SETTINGS);
    localStorage.setItem("riskSettings", JSON.stringify(DEFAULT_SETTINGS));
    window.dispatchEvent(new Event("riskUpdated"));
    setSaved(true);
  }

  if (!loaded) {
    return (
      <main className="min-h-screen bg-slate-950 p-6 text-white">
        <div className="text-slate-400">Loading settings...</div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-white">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Settings</h1>
          <p className="mt-1 text-slate-400">
            Configure trading risk limits and EdgeLog preferences.
          </p>
        </div>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">Risk Management</h2>
          <p className="mt-1 text-sm text-slate-400">
            These values are stored in the browser and can be used by your risk analytics.
          </p>

          <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
            <SettingField
              label="Starting Balance"
              description="Reference account balance for analytics."
              value={settings.startingBalance}
              onChange={(value) => updateSetting("startingBalance", value)}
            />

            <SettingField
              label="Profit Target"
              description="Your target profit amount."
              value={settings.profitTarget}
              onChange={(value) => updateSetting("profitTarget", value)}
            />

            <SettingField
              label="Maximum Drawdown"
              description="Maximum allowed account drawdown."
              value={settings.maxDD}
              onChange={(value) => updateSetting("maxDD", value)}
            />

            <SettingField
              label="Daily Loss Limit"
              description="Maximum acceptable loss for one trading day."
              value={settings.dailyLimit}
              onChange={(value) => updateSetting("dailyLimit", value)}
            />

            <SettingField
              label="Risk Per Trade"
              description="Default dollar risk used when planning a trade."
              value={settings.riskPerTrade}
              onChange={(value) => updateSetting("riskPerTrade", value)}
            />
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={saveSettings}
              className="rounded-lg bg-emerald-400 px-5 py-2.5 font-semibold text-slate-950 hover:bg-emerald-300"
            >
              Save Settings
            </button>

            <button
              type="button"
              onClick={restoreDefaults}
              className="rounded-lg border border-slate-700 bg-slate-800 px-5 py-2.5 font-semibold text-slate-300 hover:bg-slate-700"
            >
              Restore Defaults
            </button>

            {saved && (
              <span className="text-sm font-medium text-emerald-400">
                Settings saved
              </span>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">Trading Accounts</h2>
          <p className="mt-1 text-sm text-slate-400">
            Current broker import support in this project.
          </p>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            <StatusCard label="DAS Trader" value="CSV Import" />
            <StatusCard label="Thinkorswim" value="CSV Import" />
            <StatusCard label="IBKR" value="CSV Import" />
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">Data Storage</h2>
          <p className="mt-1 text-sm text-slate-400">
            EdgeLog is currently operating in local development mode.
          </p>

          <div className="mt-5 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
            <div className="font-semibold text-amber-300">Local Browser Storage</div>
            <p className="mt-1 text-sm leading-6 text-slate-400">
              Trading data and settings are currently stored in the browser. Authentication and cloud database storage can be added later.
            </p>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">EdgeLog Platform</h2>

          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InfoCard label="Environment" value="Local Development" />
            <InfoCard label="Storage" value="Browser Local Storage" />
            <InfoCard label="Authentication" value="Not Connected" />
            <InfoCard label="Cloud Database" value="Not Connected" />
          </div>
        </section>
      </div>
    </main>
  );
}

function SettingField({
  label,
  description,
  value,
  onChange,
}: {
  label: string;
  description: string;
  value: number;
  onChange: (value: string) => void;
}) {
  return (
    <label className="rounded-xl border border-slate-800 bg-slate-950 p-4">
      <div className="font-semibold text-white">{label}</div>
      <div className="mt-1 text-xs text-slate-500">{description}</div>

      <input
        type="number"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-4 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-white outline-none focus:border-emerald-500"
      />
    </label>
  );
}

function StatusCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-4">
      <div className="text-sm font-semibold text-white">{label}</div>
      <div className="mt-1 text-xs text-slate-500">{value}</div>
      <div className="mt-3 inline-flex rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-400">
        Available
      </div>
    </div>
  );
}

function InfoCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-4">
      <div className="text-xs uppercase tracking-wider text-slate-500">{label}</div>
      <div className="mt-1 font-semibold text-white">{value}</div>
    </div>
  );
}
