"use client";

import { usePathname } from "next/navigation";

import { brokerName, brokersIn, isPaperTrade, paperName } from "../../lib/accountView";
import { useTrades } from "../context/TradesContext";

const PAGES = ["/dashboard", "/trades", "/journal", "/analytics", "/playbooks"];

/** Chooses which accounts every page shows: real, by broker, practice or all. */
export default function AccountBar() {
  const pathname = usePathname();
  const { allTrades, view, setView, storageLoaded } = useTrades();

  if (!PAGES.some((page) => pathname === page || pathname.startsWith(`${page}/`))) {
    return null;
  }

  const paperCount = allTrades.filter(isPaperTrade).length;
  const realCount = allTrades.length - paperCount;
  const inReal = view === "real" || view.startsWith("real:");
  const inPaper = view === "paper" || view.startsWith("paper:");
  const group = inPaper ? "paper" : "real";
  const brokers = brokersIn(allTrades, inPaper);

  const accounts = [
    { id: "real", label: "Real accounts", count: realCount, active: inReal },
    { id: "paper", label: "Practice", count: paperCount, active: inPaper },
    { id: "all", label: "All", count: allTrades.length, active: view === "all" },
  ];

  return (
    <div className="sticky top-0 z-30 border-b border-slate-800 bg-[#0a0f18] px-6 py-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Accounts">
          <span className="text-sm text-slate-400">Showing</span>
          {accounts.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.active}
              onClick={() => setView(item.id)}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
                item.active
                  ? item.id === "paper"
                    ? "bg-amber-400 text-slate-950"
                    : "bg-emerald-400 text-slate-950"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white"
              }`}
            >
              {item.label}
              {storageLoaded && <span className="ml-2 font-normal opacity-80">{item.count}</span>}
            </button>
          ))}
        </div>

        {(inReal || inPaper) && brokers.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Broker">
            <span className="text-sm text-slate-400">{inPaper ? "Account" : "Broker"}</span>
            {[{ key: "", count: 0 }, ...brokers].map((item) => {
              const id = item.key ? `${group}:${item.key}` : group;
              const active = view === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setView(id)}
                  className={`rounded-lg border px-3 py-1 text-sm transition-colors ${
                    active
                      ? "border-emerald-400 text-emerald-300"
                      : "border-slate-700 text-slate-300 hover:border-slate-500 hover:text-white"
                  }`}
                >
                  {!item.key ? (inPaper ? "All practice" : "All brokers") : inPaper ? paperName(item.key) : brokerName(item.key)}
                  {item.key && <span className="ml-2 opacity-70">{item.count}</span>}
                </button>
              );
            })}
          </div>
        )}

        {inPaper && (
          <p className="text-sm text-amber-200">Practice trades. Not real money.</p>
        )}
        {view === "all" && paperCount > 0 && (
          <p className="text-sm text-amber-200">These totals include practice trades.</p>
        )}
      </div>
    </div>
  );
}
