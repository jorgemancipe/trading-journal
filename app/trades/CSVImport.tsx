"use client";

import { useEffect, useMemo, useState } from "react";
import {
  useTrades,
  type Trade,
} from "../context/TradesContext";
import {
  DEFAULT_COMMISSION,
  describeCommission,
  hasCommission,
  loadCommissionSettings,
  type CommissionSettings,
} from "../../lib/commissionSettings";
import { MAX_NAME, useAccountNames, useDasAccount } from "../../lib/accountNames";
import { accountId, accountKey, accountsIn, isPaperTrade, PAPER_ACCOUNT, XSP_ACCOUNT } from "../../lib/accountView";
import { overlapsSaved, savedFromDasFile, separateFromDas, schwabToExecutions } from "../../lib/schwab/autoImport";
import { scannerExecutions, useScanner } from "../../lib/schwab/scanner";
import {
  type BrokerType,
  type BuiltTrade,
  type ParseResult,
  previewTime,
  money,
  isOptionName,
  validDate,
  defaultTradingDate,
  tradeIdentity,
  shiftDate,
  crossSourceIdentity,
  parseExecutions,
  buildTrades,
} from "../../lib/tradeBuilder";

/** Not a possible account name: longer than the field allows. */
const NEW_ACCOUNT = "::new account, typed by the user::";

export default function CSVImport() {
  const { allTrades: trades, addTrades, reviewTrade, setView, storageLoaded, syncing } = useTrades();

  const [commission, setCommission] =
    useState<CommissionSettings>(DEFAULT_COMMISSION);

  const { status: scanner } = useScanner();
  const [schwabLoading, setSchwabLoading] = useState(false);
  // Schwab imports a date range so positions held overnight are matched.
  const [schwabLookbackDays, setSchwabLookbackDays] = useState(30);

  useEffect(() => {
    let cancelled = false;

    loadCommissionSettings()
      .then((settings) => {
        if (!cancelled) setCommission(settings);
      })
      .catch(() => {
        // Keep $0 if settings can't be read; the preview says so.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const [brokerType, setBrokerType] =
    useState<BrokerType>("DAS");

  // Which of the two Alpaca paper accounts the file is from.
  const [alpacaAccount, setAlpacaAccount] =
    useState(PAPER_ACCOUNT);

  // The account for files that have no account column.
  const [accountChoice, setAccountChoice] = useState("");
  const [newAccount, setNewAccount] = useState("");
  const names = useAccountNames();
  const dasLast4 = useDasAccount();

  const savedAccounts = useMemo(
    () =>
      [false, true]
        .flatMap((paper) => accountsIn(trades, paper, brokerType.toUpperCase(), names))
        .filter((account) => account.id !== "DEFAULT"),
    [trades, brokerType, names]
  );

  const accountLabel = (trade: Trade) =>
    accountsIn([trade], isPaperTrade(trade), accountKey(trade), names)[0]?.label;

  const [tradingDate, setTradingDate] =
    useState(() => defaultTradingDate());

  const [fileName, setFileName] = useState("");

  const [previewTrades, setPreviewTrades] =
    useState<BuiltTrade[]>([]);

  // One account of the preview, or "" for all of them.
  const [previewAccount, setPreviewAccount] = useState("");

  const [executionCount, setExecutionCount] =
    useState(0);

  const [skippedRows, setSkippedRows] =
    useState(0);

  const [warnings, setWarnings] =
    useState<string[]>([]);

  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [previewReady, setPreviewReady] =
    useState(false);

  const duplicateAnalysis = useMemo(() => {
    const existingSourceKeys = new Set(
      trades
        .map((trade) => trade.sourceKey)
        .filter(Boolean)
    );

    const existingTradeKeys = new Set(
      trades.map(tradeIdentity)
    );

    const seenSourceKeys = new Set<string>();

    const seenTradeKeys = new Set<string>();

    // Same trade already imported from another source (e.g. DAS vs Schwab).
    const otherSourceKeys = new Map<string, Trade[]>();

    for (const existing of trades) {
      const key = crossSourceIdentity(existing);
      otherSourceKeys.set(key, [...(otherSourceKeys.get(key) || []), existing]);
    }

    const newTrades: BuiltTrade[] = [];

    // Already imported without a stop, and this file has one.
    const missingStops: { saved: Trade; stop: number }[] = [];

    const inDas = savedFromDasFile(trades, dasLast4);

    const overlaps = overlapsSaved(previewTrades, trades);
    const overlapping: BuiltTrade[] = [];

    const crossSource: BuiltTrade[] = [];

    for (const trade of previewTrades) {
      const sourceKey = trade.sourceKey;

      const fingerprint = tradeIdentity(trade);

      const fromOtherSource = Boolean(
        otherSourceKeys
          .get(crossSourceIdentity(trade))
          ?.some(
            (other) =>
              String(other.broker || "").toUpperCase() !==
                String(trade.broker || "").toUpperCase() &&
              !separateFromDas(trade, other, dasLast4)
          )
      ) || (trade.broker === "Schwab" && inDas(trade));

      if (
        existingSourceKeys.has(sourceKey) ||
        existingTradeKeys.has(fingerprint) ||
        // Imported earlier, before its account had a name.
        existingTradeKeys.has(tradeIdentity({ ...trade, account: "DEFAULT" })) ||
        seenSourceKeys.has(sourceKey) ||
        seenTradeKeys.has(fingerprint) ||
        fromOtherSource
      ) {
        if (fromOtherSource) crossSource.push(trade);

        if (trade.stop && !seenSourceKeys.has(sourceKey)) {
          const saved = trades.find(
            (item) =>
              item.sourceKey === sourceKey ||
              tradeIdentity(item) === fingerprint
          );
          if (saved && !saved.stop && !(Number(saved.risk) > 0)) {
            missingStops.push({ saved, stop: trade.stop });
          }
        }
        seenSourceKeys.add(sourceKey);
        continue;
      }

      seenSourceKeys.add(sourceKey);
      seenTradeKeys.add(fingerprint);

      if (trade.broker === "Schwab" && overlaps(trade)) {
        overlapping.push(trade);
        continue;
      }

      newTrades.push(trade);
    }

    return {
      newTrades,
      overlapping,
      crossSource,
      missingStops,
    };
  }, [previewTrades, trades, dasLast4]);

  const previewAccounts = useMemo(() => {
    const paper = previewTrades.length > 0 && previewTrades.every(isPaperTrade);
    const broker = previewTrades.length ? accountKey(previewTrades[0]) : "";
    return broker ? accountsIn(previewTrades, paper, broker, names) : [];
  }, [previewTrades, names]);

  // What the chosen account button leaves on screen. Only this is imported.
  const shown = useMemo(() => {
    const inAccount = (trade: BuiltTrade) => !previewAccount || accountId(trade) === previewAccount;
    const newTrades = duplicateAnalysis.newTrades.filter(inAccount);
    const overlapping = duplicateAnalysis.overlapping.filter(inAccount);
    const all = previewTrades.filter(inAccount);
    return {
      all,
      newTrades,
      newKeys: new Set(newTrades.map((trade) => trade.sourceKey)),
      overlapping: new Set(overlapping),
      crossSourceCount: duplicateAnalysis.crossSource.filter(inAccount).length,
      duplicateCount: all.length - newTrades.length - overlapping.length,
    };
  }, [previewAccount, previewTrades, duplicateAnalysis]);

  const shownName =
    previewAccounts.find((account) => account.id === previewAccount)?.label || "";

  const totalFees = useMemo(
    () =>
      shown.all.reduce(
        (sum, trade) => sum + (trade.commission || 0) + (trade.fees || 0),
        0
      ),
    [shown]
  );

  const totalPnL = useMemo(
    () =>
      shown.all.reduce(
        (sum, trade) => sum + trade.profit,
        0
      ),
    [shown]
  );

  function resetPreview() {
    setPreviewTrades([]);
    setPreviewAccount("");
    setExecutionCount(0);
    setSkippedRows(0);
    setWarnings([]);
    setFileName("");
    setMessage("");
    setPreviewReady(false);
  }

  /**
   * Builds the preview from executions (from a file or from Schwab).
   * `brokerCosts` = the source reports real commissions/fees (Schwab), so the
   * Settings rate is not applied.
   */
  function showPreview(
    parsed: ParseResult,
    brokerCosts: boolean
  ) {
    // Schwab and Alpaca files can cover several days: match positions across
    // days and save only finished trades.
    const multiDay = brokerCosts || brokerType === "Alpaca";
    const commissionNotes: string[] = [];

    if (brokerCosts) {
      commissionNotes.push(
        "Commissions and fees come from Schwab (exact amounts per execution)."
      );
    } else if (brokerType === "Alpaca") {
      commissionNotes.push(
        "No commission is applied to Alpaca practice trades."
      );
    } else {
      // Files without their own commission (DAS exports) use the rate
      // saved in Settings > Commissions & Fees.
      const fileHasCosts = parsed.executions.some(
        (execution) =>
          execution.commission !== 0 || execution.fees !== 0
      );

      if (!fileHasCosts && parsed.executions.length > 0) {
        if (hasCommission(commission)) {
          for (const execution of parsed.executions) {
            const isOption = (execution.multiplier || 1) > 1;
            execution.commission =
              execution.quantity *
                (isOption
                  ? commission.perContract
                  : commission.perShare) +
              commission.perOrder;
          }

          commissionNotes.push(
            `Commission from Settings applied: ${describeCommission(
              commission
            )}. Change it in Settings > Commissions & Fees.`
          );
        } else {
          commissionNotes.push(
            "No commission applied ($0 in Settings > Commissions & Fees). Regulatory fees on sells and short-borrow fees are not included."
          );
        }
      }
    }

    const built = buildTrades(parsed.executions, { multiDay });

    let builtTrades = built.trades;
    let builtWarnings = built.warnings;
    const openNotes: string[] = [];

    if (!multiDay) {
      // A file covers one day: an option position still open at the end
      // of it cannot be completed from DAS files, so it is not saved.
      const openOptions = builtTrades.filter(
        (trade) => trade.open && isOptionName(String(trade.symbol))
      );

      if (openOptions.length) {
        builtTrades = builtTrades.filter(
          (trade) => !(trade.open && isOptionName(String(trade.symbol)))
        );
        builtWarnings = builtWarnings.filter(
          (warning) =>
            !openOptions.some((trade) =>
              warning.startsWith(`${trade.symbol}: `)
            )
        );
        openNotes.push(
          `${openOptions.length} option position(s) still open at the end of this file and not imported: ${openOptions
            .map((trade) => `${trade.symbol} (${trade.direction})`)
            .join(", ")}. Once closed, import them with Schwab (no file needed), which matches positions held overnight.`
        );
      }
    }

    if (multiDay) {
      const stillOpen = builtTrades.filter((trade) => trade.open);
      builtTrades = builtTrades.filter((trade) => !trade.open);
      builtWarnings = builtWarnings.filter(
        (warning) => !warning.includes("position remains open")
      );

      if (stillOpen.length) {
        openNotes.push(
          `${stillOpen.length} position(s) still open and not imported yet: ${stillOpen
            .map((trade) => `${trade.symbol} (${trade.direction})`)
            .join(", ")}. They will be imported once they are closed.`
        );
      }
    }

    setExecutionCount(parsed.executions.length);
    setSkippedRows(parsed.skippedRows);

    setWarnings([
      ...commissionNotes,
      ...openNotes,
      ...parsed.warnings,
      ...builtWarnings,
    ]);

    setPreviewTrades(builtTrades);

    setPreviewReady(true);

    if (!builtTrades.length) {
      setMessage(
        multiDay
          ? "No finished trades to import."
          : "No valid trades could be built from these executions."
      );
    } else {
      setMessage(
        "Preview generated. No trades have been saved."
      );
    }
  }

  async function handleFile(file: File) {
    resetPreview();

    setFileName(file.name);

    if (!validDate(tradingDate)) {
      setMessage(
        "Please select a valid trading date before uploading the CSV."
      );
      return;
    }

    const chosen = (accountChoice === NEW_ACCOUNT ? newAccount : accountChoice).trim();

    if (accountChoice === NEW_ACCOUNT && !chosen && brokerType !== "Alpaca") {
      setMessage("Type a name for the new account first.");
      return;
    }

    try {
      const text = await file.text();

      const parsed = parseExecutions(
        text,
        brokerType,
        tradingDate,
        brokerType === "Alpaca" ? alpacaAccount : chosen || undefined
      );

      if (
        chosen &&
        brokerType !== "Alpaca" &&
        parsed.executions.some((item) => accountId(item) !== accountId({ account: chosen }))
      ) {
        parsed.warnings.unshift(
          "This file has its own account numbers, so those are used instead of the account you chose. Check the Account column."
        );
      }

      showPreview(parsed, false);
    } catch (error) {
      console.error("CSV parsing failed:", error);

      setMessage(
        "Unable to read this CSV file. No trades were saved."
      );
    }
  }

  async function handleSchwabImport() {
    resetPreview();

    if (!validDate(tradingDate)) {
      setMessage("Please select a valid trading date first.");
      return;
    }

    const fromDate = shiftDate(tradingDate, -schwabLookbackDays);

    setSchwabLoading(true);
    setMessage(
      `Reading your Schwab trades from ${fromDate} to ${tradingDate}...`
    );

    try {
      const data = await scannerExecutions(fromDate, tradingDate);
      const executions = schwabToExecutions(data.executions);

      const warnings: string[] = [];

      if (data.skipped) {
        warnings.push(
          `${data.skipped} Schwab item(s) were skipped (futures, bonds, funds or other non-stock, non-option assets).`
        );
      }

      for (const item of data.executions) {
        if (item.event === "EXPIRATION") {
          warnings.push(
            `${item.symbol}: expired on ${item.date.slice(0, 10)} (closed at $0).`
          );
        } else if (item.event === "ASSIGNMENT" && item.assetType === "OPTION") {
          warnings.push(
            `${item.symbol}: assigned/exercised on ${item.date.slice(0, 10)}. The option is closed at $0 and the stock delivery is recorded separately; check these trades.`
          );
        }
      }

      if (!executions.length) {
        setMessage(
          `Schwab shows no stock or option trades from ${fromDate} to ${tradingDate}.`
        );
        return;
      }

      setFileName(`Schwab — ${fromDate} to ${tradingDate}`);
      showPreview(
        { executions, warnings, skippedRows: 0 },
        true
      );
    } catch (error) {
      console.error("Schwab import failed:", error);
      setMessage(error instanceof Error ? error.message : "Could not reach Schwab. Please try again.");
    } finally {
      setSchwabLoading(false);
    }
  }

  /** Adds only the stop (and its risk) to trades that are already saved. */
  async function addMissingStops() {
    const items = duplicateAnalysis.missingStops;
    if (!items.length || saving || syncing || !storageLoaded) return;

    setSaving(true);
    let done = 0;

    try {
      for (const { saved, stop } of items) {
        const result = await reviewTrade(String(saved.id), {
          strategy: saved.strategy || "",
          grade: saved.grade || "",
          notes: saved.notes || "",
          stop,
        });

        if (!result.success) {
          setMessage(
            `Stops added to ${done} of ${items.length} trade(s). ${saved.symbol} failed: ${result.error || "Unknown error"}`
          );
          return;
        }
        done++;
      }

      setMessage(
        `Stops added to ${done} trade(s). R is now based on each trade's own risk.`
      );
    } finally {
      setSaving(false);
    }
  }

  async function appendTrades() {
  if (!previewReady || saving || syncing || !storageLoaded) {
    return;
  }

  const newTrades = shown.newTrades;

  if (newTrades.length === 0) {
    setMessage("No new trades to import.");
    return;
  }

  if (
    !confirm(
      `Import ${newTrades.length} new trade(s)${shownName ? ` into ${shownName}` : previewAccounts.length > 1 ? " from all accounts" : ""}?\n\n` +
        "Existing trades will not be modified.\n\n" +
        "Continue only after reviewing the preview."
    )
  ) {
    return;
  }

  setSaving(true);

  try {
    const result = await addTrades(newTrades);

    if (!result.success) {
      setMessage(
        `Import failed: ${result.error || "Unknown error"}`
      );
      return;
    }

    setMessage(
      `Supabase confirmed ${result.added} new trade(s). ` +
        `${result.skipped} duplicate(s) skipped.`
    );

    // Show practice trades right away: they are hidden under Real accounts.
    if (newTrades.every(isPaperTrade)) setView("paper");

    // Importing one account at a time: keep the others ready. The trades just
    // saved now show as duplicates.
    if (previewAccount && duplicateAnalysis.newTrades.length > newTrades.length) return;

    setPreviewTrades([]);
    setPreviewReady(false);
    setFileName("");
  } catch (error) {
    console.error("Import failed:", error);

    setMessage(
      "Import failed. Check Supabase before retrying."
    );
  } finally {
    setSaving(false);
  }
}

   

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-950 p-6 text-white">
      <div className="mb-5">
        <h2 className="text-xl font-bold">
          Import Trades
        </h2>

        <p className="mt-1 text-sm text-slate-400">
          Import broker executions and review the
          calculated trades before saving.
        </p>

        <p className="mt-2 text-xs text-emerald-400">
          Protected mode: Replace All Trades is disabled.
        </p>
      </div>

      <div className="space-y-5">
        <div>
          <label
            htmlFor="broker-source"
            className="block text-sm text-slate-400"
          >
            Broker Source
          </label>

          <select
            id="broker-source"
            value={brokerType === "Alpaca" ? alpacaAccount : brokerType}
            onChange={(event) => {
              const value = event.target.value;
              if (value === PAPER_ACCOUNT || value === XSP_ACCOUNT) {
                setBrokerType("Alpaca");
                setAlpacaAccount(value);
              } else {
                setBrokerType(value as BrokerType);
              }
              setAccountChoice("");
              resetPreview();
            }}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 p-3 text-white"
          >
            <option value="DAS">DAS Trader</option>
            <option value="IBKR">
              Interactive Brokers
            </option>
            <option value="Thinkorswim">
              Thinkorswim
            </option>
            <option value="Schwab">
              Schwab (no file needed)
            </option>
            <option value={PAPER_ACCOUNT}>
              Alpaca Paper Day Trading (practice)
            </option>
            <option value={XSP_ACCOUNT}>
              Alpaca Paper XSP Spreads (practice)
            </option>
          </select>
        </div>

        <div>
          <label
            htmlFor="trading-date"
            className="block text-sm text-slate-400"
          >
            Trading Date
          </label>

          <input
            id="trading-date"
            type="date"
            suppressHydrationWarning
            value={tradingDate}
            onChange={(event) => {
              setTradingDate(event.target.value);
              resetPreview();
            }}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 p-3 text-white"
          />

          <p className="mt-1 text-xs text-slate-500">
            Filled in automatically with today&apos;s
            date in New York time (Friday on weekends).
            Change it only if your file is from another
            day. If the file includes its own dates,
            those are used instead.
          </p>
        </div>

        {brokerType === "Schwab" ? (
          <div className="rounded-lg border border-slate-700 bg-slate-900 p-4">
            {!scanner ? (
              <p className="text-sm text-slate-400">Checking the scanner...</p>
            ) : !scanner.linked || scanner.state !== "ok" ? (
              <p className="text-sm text-amber-200">
                {scanner.linked ? scanner.message : "EdgeLog is not connected to your scanner in this browser."} See
                Settings &gt; Schwab trades.
              </p>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm text-slate-400">
                  <p>
                    Reads your stock and option trades, with
                    Schwab&apos;s exact fees, up to the trading
                    date above. Positions held overnight are
                    matched; only finished trades are imported.
                  </p>
                  <label className="mt-2 flex items-center gap-2">
                    <span>Look back</span>
                    <select
                      id="schwab-lookback"
                      value={schwabLookbackDays}
                      onChange={(event) =>
                        setSchwabLookbackDays(
                          Number(event.target.value)
                        )
                      }
                      className="rounded-md border border-slate-700 bg-slate-950 p-1.5 text-white"
                    >
                      <option value={7}>7 days</option>
                      <option value={30}>30 days</option>
                      <option value={90}>90 days</option>
                      {/* A little under a year: Schwab refuses anything older. */}
                      <option value={360}>1 year</option>
                    </select>
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSchwabImport()}
                  disabled={schwabLoading}
                  className="rounded-lg bg-emerald-600 px-5 py-3 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {schwabLoading
                    ? "Reading Schwab..."
                    : "Import from Schwab"}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            {brokerType !== "Alpaca" && (
              <div>
                <label htmlFor="import-account" className="block text-sm text-slate-400">
                  Account
                </label>
                <select
                  id="import-account"
                  value={accountChoice}
                  onChange={(event) => {
                    setAccountChoice(event.target.value);
                    resetPreview();
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 p-3 text-white"
                >
                  <option value="">Use the account in the file</option>
                  {savedAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.label}
                    </option>
                  ))}
                  <option value={NEW_ACCOUNT}>New account...</option>
                </select>
                {accountChoice === NEW_ACCOUNT && (
                  <input
                    id="new-account"
                    aria-label="New account name"
                    value={newAccount}
                    maxLength={MAX_NAME}
                    onChange={(event) => {
                      setNewAccount(event.target.value);
                      resetPreview();
                    }}
                    placeholder="Name of the new account, e.g. IBKR Margin"
                    className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 p-3 text-white"
                  />
                )}
                <p className="mt-1 text-xs text-slate-500">
                  If the file has its own account numbers, those are always
                  used. Choose an account for files without them.
                </p>
              </div>
            )}

            <div>
            <label
              htmlFor="csv-file"
              className="block text-sm text-slate-400"
            >
              Select Broker CSV File
            </label>

            <input
              id="csv-file"
              type="file"
              accept=".csv,.txt"
              onChange={(event) => {
                const file = event.target.files?.[0];

                if (file) {
                  void handleFile(file);
                }

                event.target.value = "";
              }}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 p-3 text-white"
            />
            </div>
          </div>
        )}

        {fileName && (
          <p className="text-sm text-slate-400">
            Source: {fileName}
          </p>
        )}

        {message && (
          <div
            role="status"
            className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 text-sm text-sky-300"
          >
            {message}
          </div>
        )}

        {previewReady && (
          <div className="space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-5">
            <h3 className="text-lg font-bold">
              Import Preview
            </h3>

            {previewAccounts.length > 1 && (
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Preview account">
                <span className="text-sm text-slate-400">Account</span>
                {[{ id: "", label: "All accounts", count: previewTrades.length }, ...previewAccounts].map((account) => (
                  <button
                    key={account.id}
                    type="button"
                    aria-pressed={previewAccount === account.id}
                    disabled={saving}
                    onClick={() => setPreviewAccount(account.id)}
                    className={`rounded-lg border px-3 py-2 text-sm transition-colors ${
                      previewAccount === account.id
                        ? "border-emerald-400 text-emerald-300"
                        : "border-slate-700 text-slate-300 hover:border-slate-500 hover:text-white"
                    }`}
                  >
                    {account.label}
                    <span className="ml-2 opacity-70">{account.count}</span>
                  </button>
                ))}
                <span className="text-xs text-slate-500">
                  Only the account you choose is shown and imported.
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <PreviewCard
                label={previewAccounts.length > 1 ? "Executions (all accounts)" : "Executions"}
                value={String(executionCount)}
              />

              <PreviewCard
                label="Built Trades"
                value={String(shown.all.length)}
              />

              <PreviewCard
                label="New Trades"
                value={String(
                  shown.newTrades.length
                )}
              />

              <PreviewCard
                label="Possible Duplicates"
                value={String(
                  shown.duplicateCount
                )}
              />

              <PreviewCard
                label="Skipped Rows"
                value={String(skippedRows)}
              />

              <PreviewCard
                label="P&L of all trades found (after fees)"
                value={`$${money(totalPnL)}`}
              />

              <PreviewCard
                label="Commissions & Fees"
                value={`$${money(totalFees)}`}
              />
            </div>

            {shown.crossSourceCount > 0 && (
              <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 text-sm text-sky-200">
                {shown.crossSourceCount} trade(s)
                were already imported from another source
                (for example a DAS file) and will be skipped,
                so nothing is counted twice.
              </div>
            )}

            {shown.overlapping.size > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-300">
                {shown.overlapping.size} trade(s) overlap a
                Schwab trade you already saved and will not be imported, so
                nothing is counted twice. They are marked
                &quot;Overlaps a saved trade&quot; below.
              </div>
            )}

            {warnings.length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-300">
                <h4 className="mb-2 font-bold">
                  Import Warnings
                </h4>

                <ul className="list-disc space-y-1 pl-5">
                  {warnings.map((warning, index) => (
                    <li key={index}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[1050px] text-left text-sm">
                <thead className="bg-slate-800 text-slate-400">
                  <tr>
                    <th className="p-3">Opened (NY)</th>
                    <th className="p-3">Closed (NY)</th>
                    <th className="p-3">Account</th>
                    <th className="p-3">Symbol</th>
                    <th className="p-3">Direction</th>
                    <th className="p-3">Quantity</th>
                    <th className="p-3">Entry</th>
                    <th className="p-3">Exit</th>
                    <th className="p-3">Stop</th>
                    <th className="p-3">Gross P&L</th>
                    <th className="p-3">Fees</th>
                    <th className="p-3">Net P&L</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-800">
                  {shown.all.map((trade) => {
                    const isNew =
                      shown.newKeys.has(trade.sourceKey);

                    return (
                      <tr key={trade.sourceKey}>
                        <td className="whitespace-nowrap p-3 text-slate-300">
                          {previewTime(trade.entryDate)}
                        </td>

                        <td className="whitespace-nowrap p-3 text-slate-300">
                          {trade.open ? "—" : previewTime(trade.exitDate)}
                        </td>

                        <td className="whitespace-nowrap p-3 text-slate-300">
                          {accountLabel(trade)}
                        </td>

                        <td className="p-3 font-semibold">
                          {trade.symbol}
                        </td>

                        <td className="p-3">
                          {trade.direction}
                        </td>

                        <td className="p-3">
                          {trade.quantity}
                        </td>

                        <td className="p-3">
                          {trade.entry.toFixed(4)}
                        </td>

                        <td className="p-3">
                          {trade.open
                            ? "OPEN"
                            : trade.exit.toFixed(4)}
                        </td>

                        <td className="p-3 text-slate-400">
                          {trade.stop ? trade.stop.toFixed(4) : "—"}
                        </td>

                        <td
                          className={
                            trade.grossProfit >= 0
                              ? "p-3 text-emerald-400/80"
                              : "p-3 text-red-400/80"
                          }
                        >
                          {money(trade.grossProfit)}
                        </td>

                        <td className="p-3 text-slate-400">
                          {money(
                            (trade.commission || 0) +
                              (trade.fees || 0)
                          )}
                        </td>

                        <td
                          className={
                            trade.profit >= 0
                              ? "p-3 font-semibold text-emerald-400"
                              : "p-3 font-semibold text-red-400"
                          }
                        >
                          {money(trade.profit)}
                        </td>

                        <td className="p-3">
                          {isNew
                            ? "New"
                            : shown.overlapping.has(trade)
                              ? "Overlaps a saved trade"
                              : "Possible duplicate"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-950 p-3 text-xs text-slate-400">
              Preview only. No trades have been saved.
              Review the execution count, positions,
              and P&L before importing.
            </div>

            {duplicateAnalysis.missingStops.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sky-500/30 bg-sky-500/10 p-4 text-sm text-sky-200">
                <p>
                  {duplicateAnalysis.missingStops.length} saved trade(s)
                  have no stop, and this file includes it. Prices,
                  quantities and P&amp;L will not change.
                </p>
                <button
                  type="button"
                  onClick={() => void addMissingStops()}
                  disabled={saving || syncing || !storageLoaded}
                  className="rounded-lg bg-sky-500 px-4 py-2 font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {saving ? "Adding stops..." : "Add stops to saved trades"}
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => {
  void appendTrades();
}}
               disabled={
  shown.newTrades.length === 0 ||
  saving ||
  syncing ||
  !storageLoaded
}
                className="rounded-lg bg-emerald-600 px-5 py-3 font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {shownName ? `Append New Trades: ${shownName}` : "Append New Trades"}
              </button>

              <button
                type="button"
      
                onClick={resetPreview}
                className="rounded-lg border border-slate-600 bg-slate-800 px-5 py-3 font-semibold text-white hover:bg-slate-700"
              >
                Cancel Preview
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function PreviewCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-950 p-3">
      <div className="text-xs text-slate-400">
        {label}
      </div>

      <div className="mt-1 text-lg font-bold">
        {value}
      </div>
    </div>
  );
}