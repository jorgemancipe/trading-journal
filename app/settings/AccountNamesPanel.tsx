"use client";

import { useMemo, useState } from "react";

import { MAX_NAME, nameKey, saveAccountNames, useAccountNames, useDasAccount } from "../../lib/accountNames";
import { accountNumber, accountsIn, brokerName, brokersIn, paperName } from "../../lib/accountView";
import { useTrades } from "../context/TradesContext";

/** Lets the user name each account. Only the name shown changes. */
export default function AccountNamesPanel() {
  const { allTrades, storageLoaded } = useTrades();
  const names = useAccountNames();
  const dasAccount = useDasAccount();
  const [dasEdit, setDasEdit] = useState<string | null>(null);
  const das = dasEdit ?? dasAccount;
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [newLast4, setNewLast4] = useState("");
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const accounts = useMemo(
    () =>
      [false, true].flatMap((paper) =>
        brokersIn(allTrades, paper)
          // The two Alpaca practice accounts already have fixed names.
          .filter(({ key }) => !(paper && key.startsWith("ALPACA")))
          .flatMap(({ key }) =>
            accountsIn(allTrades, paper, key, names).map((account) => ({
              ...account,
              label: accountNumber(account.id),
              key: nameKey(key, account.id),
              broker: paper ? paperName(key) : brokerName(key),
            }))
          )
      ),
    [allTrades, names]
  );

  const dasName = names[nameKey("SCHWAB", `SCHWAB-${das}`)];

  const canAdd = newLast4.length === 4 && newName.trim() !== "";

  async function save(added: Record<string, string> = {}) {
    if (das && das.length !== 4) {
      setStatus("");
      setError("Type exactly 4 digits for the DAS account, or leave it empty.");
      return;
    }
    setSaving(true);
    setStatus("");
    setError("");
    try {
      await saveAccountNames({ ...names, ...edits, ...added }, das);
      setEdits({});
      setDasEdit(null);
      if (Object.keys(added).length) {
        setNewLast4("");
        setNewName("");
      }
      setStatus("Account names saved.");
    } catch {
      setError("Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
      <h2 className="text-xl font-semibold">Account names</h2>
      <p className="mt-1 text-sm text-slate-400">
        Give each account a name you will recognize. Only the name shown
        changes: your trades and account numbers stay the same. Leave it empty
        to show the number. Accounts appear here after their first import, or you can add a Schwab account below.
      </p>

      {accounts.length === 0 ? (
        <p className="mt-5 text-sm text-slate-400">
          {storageLoaded ? "No accounts yet." : "Loading accounts..."}
        </p>
      ) : (
        <>
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            {accounts.map((account) => (
              <div key={account.key} className="rounded-xl border border-slate-800 bg-slate-950 p-4">
                <label htmlFor={`name-${account.key}`} className="font-semibold text-slate-100">
                  {account.broker} {account.label}
                </label>
                <p className="mt-1 text-xs text-slate-500">
                  {account.count} trade{account.count === 1 ? "" : "s"}
                </p>
                <input
                  id={`name-${account.key}`}
                  value={edits[account.key] ?? names[account.key] ?? ""}
                  maxLength={MAX_NAME}
                  disabled={saving}
                  placeholder="Example: Day trading"
                  onChange={(event) => {
                    const { value } = event.target;
                    setStatus("");
                    setEdits((previous) => ({ ...previous, [account.key]: value }));
                  }}
                  className="mt-3 w-full rounded-lg border border-slate-700 bg-slate-900 p-3 text-white disabled:opacity-60"
                />
              </div>
            ))}
          </div>

          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950 p-4">
            <h3 className="font-semibold text-slate-100">Add a Schwab account</h3>
            <p className="mt-1 text-xs text-slate-500">
              For an account with no trades in EdgeLog yet. Its trades go to it
              once they are imported. To remove it, clear its name and save.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <input
                id="new-account-last4"
                aria-label="Last 4 digits of the new account"
                value={newLast4}
                inputMode="numeric"
                maxLength={4}
                disabled={saving}
                placeholder="Last 4"
                onChange={(event) => setNewLast4(event.target.value.replace(/\D/g, ""))}
                className="w-28 rounded-lg border border-slate-700 bg-slate-900 p-3 text-white disabled:opacity-60"
              />
              <input
                id="new-account-name"
                aria-label="Name of the new account"
                value={newName}
                maxLength={MAX_NAME}
                disabled={saving}
                placeholder="Name"
                onChange={(event) => setNewName(event.target.value)}
                className="w-56 rounded-lg border border-slate-700 bg-slate-900 p-3 text-white disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => void save({ [nameKey("SCHWAB", `SCHWAB-${newLast4}`)]: newName })}
                disabled={saving || !canAdd}
                className="rounded-lg border border-slate-700 px-4 py-3 font-semibold text-slate-200 hover:border-emerald-500/60 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Add account
              </button>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950 p-4">
            <label htmlFor="das-account" className="font-semibold text-slate-100">
              Which Schwab account does DAS trade through?
            </label>
            <p className="mt-1 text-xs text-slate-500">
              Last 4 digits. EdgeLog then compares DAS trades only with that
              account, so trades in your other Schwab accounts are not skipped
              as copies. Leave it empty if you don&apos;t use DAS with Schwab.
            </p>
            <div className="mt-3 flex items-center gap-3">
              <input
                id="das-account"
                value={das}
                inputMode="numeric"
                maxLength={4}
                disabled={saving}
                placeholder="1234"
                onChange={(event) => {
                  setStatus("");
                  setError("");
                  setDasEdit(event.target.value.replace(/\D/g, ""));
                }}
                className="w-28 rounded-lg border border-slate-700 bg-slate-900 p-3 text-white disabled:opacity-60"
              />
              {dasName && <span className="text-sm text-emerald-300">{dasName}</span>}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving || (Object.keys(edits).length === 0 && dasEdit === null)}
            className="mt-5 rounded-xl bg-emerald-500 px-5 py-3 font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save Account Names"}
          </button>
        </>
      )}

      {status && (
        <div role="status" className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-300">
          {status}
        </div>
      )}
      {error && (
        <div role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          {error}
        </div>
      )}
    </section>
  );
}
