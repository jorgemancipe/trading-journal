"use client";

import { useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import BackupPanel from "./BackupPanel";
import RestorePanel from "./RestorePanel";
import DataCheckPanel from "./DataCheckPanel";
import AccountNamesPanel from "./AccountNamesPanel";
import CommissionPanel from "./CommissionPanel";
import SchwabPanel from "./SchwabPanel";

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

function n(value: unknown, fallback: number) {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

function saveLocal(settings: RiskSettings) {
  localStorage.setItem("riskSettings", JSON.stringify(settings));
  window.dispatchEvent(new Event("riskUpdated"));
}

function readLocal(): RiskSettings {
  try {
    const stored = localStorage.getItem("riskSettings");
    if (!stored) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(stored);
    return {
      startingBalance: n(parsed.startingBalance, DEFAULT_SETTINGS.startingBalance),
      profitTarget: n(parsed.profitTarget, DEFAULT_SETTINGS.profitTarget),
      maxDD: n(parsed.maxDD, DEFAULT_SETTINGS.maxDD),
      dailyLimit: n(parsed.dailyLimit, DEFAULT_SETTINGS.dailyLimit),
      riskPerTrade: n(parsed.riskPerTrade, DEFAULT_SETTINGS.riskPerTrade),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<RiskSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [source, setSource] = useState("Loading...");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadSettings() {
      const localSettings = readLocal();
      setSettings(localSettings);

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
          .from("user_settings")
          .select(
            "starting_balance, profit_target, max_drawdown, daily_loss_limit, risk_per_trade"
          )
          .eq("user_id", user.id)
          .maybeSingle();

        if (loadError) throw loadError;
        if (cancelled) return;

        if (data) {
          const cloudSettings: RiskSettings = {
            startingBalance: n(data.starting_balance, DEFAULT_SETTINGS.startingBalance),
            profitTarget: n(data.profit_target, DEFAULT_SETTINGS.profitTarget),
            maxDD: n(data.max_drawdown, DEFAULT_SETTINGS.maxDD),
            dailyLimit: n(data.daily_loss_limit, DEFAULT_SETTINGS.dailyLimit),
            riskPerTrade: n(data.risk_per_trade, DEFAULT_SETTINGS.riskPerTrade),
          };

          setSettings(cloudSettings);
          saveLocal(cloudSettings);
          setSource("Supabase cloud storage");
          setStatus("Cloud settings loaded successfully.");
        } else {
          setSource("Local fallback");
          setStatus(
            "No cloud settings exist yet. Current local settings are ready to save to Supabase."
          );
        }
      } catch (loadFailure) {
        console.error("Settings cloud load failed:", loadFailure);
        if (!cancelled) {
          setSource("Local fallback");
          setError(
            loadFailure instanceof Error
              ? loadFailure.message
              : "Cloud settings could not be loaded."
          );
        }
      } finally {
        if (!cancelled) setLoaded(true);
      }
    }

    void loadSettings();

    return () => {
      cancelled = true;
    };
  }, []);

  function updateSetting(field: keyof RiskSettings, value: string) {
    const numericValue = Number(value);
    setSettings((current) => ({
      ...current,
      [field]: Number.isFinite(numericValue) ? numericValue : 0,
    }));
    setStatus("");
    setError("");
  }

  async function saveSettings() {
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

      const { error: saveError } = await supabase.from("user_settings").upsert(
        {
          user_id: user.id,
          starting_balance: settings.startingBalance,
          profit_target: settings.profitTarget,
          max_drawdown: settings.maxDD,
          daily_loss_limit: settings.dailyLimit,
          risk_per_trade: settings.riskPerTrade,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );

      if (saveError) throw saveError;

      saveLocal(settings);
      setSource("Supabase cloud storage");
      setStatus("Settings saved to Supabase successfully.");
    } catch (saveFailure) {
      console.error("Settings save failed:", saveFailure);
      saveLocal(settings);
      setError(
        `$${""}`.slice(1) +
          (saveFailure instanceof Error
            ? `${saveFailure.message} Local fallback was preserved.`
            : "Cloud save failed. Local fallback was preserved.")
      );
    } finally {
      setSaving(false);
    }
  }

  async function restoreDefaults() {
    if (!confirm("Restore the default risk settings and save them to Supabase?")) {
      return;
    }

    setSettings(DEFAULT_SETTINGS);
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

      const { error: saveError } = await supabase.from("user_settings").upsert(
        {
          user_id: user.id,
          starting_balance: DEFAULT_SETTINGS.startingBalance,
          profit_target: DEFAULT_SETTINGS.profitTarget,
          max_drawdown: DEFAULT_SETTINGS.maxDD,
          daily_loss_limit: DEFAULT_SETTINGS.dailyLimit,
          risk_per_trade: DEFAULT_SETTINGS.riskPerTrade,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );

      if (saveError) throw saveError;

      saveLocal(DEFAULT_SETTINGS);
      setSource("Supabase cloud storage");
      setStatus("Default settings restored and saved to Supabase.");
    } catch (restoreFailure) {
      console.error("Restore defaults failed:", restoreFailure);
      saveLocal(DEFAULT_SETTINGS);
      setError(
        restoreFailure instanceof Error
          ? `${restoreFailure.message} Local defaults were preserved.`
          : "Cloud restore failed. Local defaults were preserved."
      );
    } finally {
      setSaving(false);
    }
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
      <div className="windows mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-3xl font-bold">Settings</h1>
            <p className="mt-1 text-slate-400">
              Configure trading risk limits and EdgeLog preferences.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900 px-4 py-3">
            <div className="text-xs uppercase tracking-wider text-slate-500">
              Settings Source
            </div>
            <div className="mt-1 text-sm font-semibold text-white">{source}</div>
          </div>
        </div>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">Risk Management</h2>
          <p className="mt-1 text-sm text-slate-400">
            Cloud settings are synchronized with the existing browser riskSettings fallback.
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
              description="Your normal dollar risk per trade. Used to show trades in R when a trade has no stop entered in its review."
              value={settings.riskPerTrade}
              onChange={(value) => updateSetting("riskPerTrade", value)}
            />
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={saveSettings}
              disabled={saving}
              className="rounded-lg bg-emerald-400 px-5 py-2.5 font-semibold text-slate-950 hover:bg-emerald-300 disabled:opacity-40"
            >
              {saving ? "Saving..." : "Save Settings"}
            </button>

            <button
              type="button"
              onClick={restoreDefaults}
              disabled={saving}
              className="rounded-lg border border-slate-700 bg-slate-800 px-5 py-2.5 font-semibold text-slate-300 hover:bg-slate-700 disabled:opacity-40"
            >
              Restore Defaults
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

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">Trading Accounts</h2>
          <p className="mt-1 text-sm text-slate-400">
            Current broker import support in this project.
          </p>
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <StatusCard label="DAS Trader" value="CSV Import" />
            <StatusCard label="Thinkorswim" value="CSV Import" />
            <StatusCard label="IBKR" value="CSV Import" />
            <StatusCard label="Alpaca Paper (2 practice accounts)" value="CSV Import" />
          </div>
        </section>

        <SchwabPanel />

        <AccountNamesPanel />

        <CommissionPanel />

        <DataCheckPanel />

        <BackupPanel />

        <RestorePanel />

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">Data Storage</h2>
          <p className="mt-1 text-sm text-slate-400">
            Risk settings now use authenticated Supabase storage with browser fallback.
          </p>
          <div className="mt-5 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
            <div className="font-semibold text-emerald-300">Cloud + Local Safety</div>
            <p className="mt-1 text-sm leading-6 text-slate-400">
              Supabase stores the account settings. The existing riskSettings localStorage key is maintained as a fallback for current analytics components.
            </p>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">EdgeLog Platform</h2>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InfoCard label="Environment" value="Production" />
            <InfoCard label="Trade Storage" value="Supabase + Local Backup" />
            <InfoCard label="Authentication" value="Connected" />
            <InfoCard label="Settings Storage" value="Supabase + Local Fallback" />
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
