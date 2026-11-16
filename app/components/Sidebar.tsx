"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export default function Sidebar() {
  const pathname = usePathname();

  const linkClass = (href: string) =>
    [
      "block w-full rounded-xl px-4 py-3 text-left text-sm font-medium",
      "transition-colors",
      pathname === href
        ? "bg-emerald-400 text-slate-950"
        : "text-slate-300 hover:bg-slate-800 hover:text-white",
    ].join(" ");

  const disabledClass =
    "w-full rounded-xl px-4 py-3 text-left text-sm font-medium text-slate-600 cursor-default";

  return (
    <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col border-r border-slate-800 bg-[#0a0f18] text-white">
      <div className="border-b border-slate-800 p-6">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-400 font-black text-slate-950">
            E
          </div>

          <div>
            <h1 className="text-xl font-bold text-white">
              EdgeLog
            </h1>

            <p className="text-xs uppercase tracking-wider text-slate-500">
              Trading Journal
            </p>
          </div>
        </div>
      </div>

      <nav
        className="flex-1 space-y-1 p-4"
        aria-label="Primary navigation"
      >
        <Link
          href="/dashboard"
          className={linkClass("/dashboard")}
        >
          Dashboard
        </Link>

        <Link
          href="/trades"
          className={linkClass("/trades")}
        >
          Trades
        </Link>

        <Link
          href="/journal"
          className={linkClass("/journal")}
        >
          Journal
        </Link>

        <div className="my-4 border-t border-slate-800" />

        <button
          type="button"
          disabled
          className={disabledClass}
        >
          Analytics
        </button>

        <button
          type="button"
          disabled
          className={disabledClass}
        >
          Playbooks
        </button>
      </nav>

      <div className="border-t border-slate-800 p-4">
        <button
          type="button"
          disabled
          className={disabledClass}
        >
          Settings
        </button>

        <div className="mt-4 rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500">
            EdgeLog
          </div>

          <div className="mt-1 text-sm font-medium text-white">
            Local Development
          </div>

          <p className="mt-2 text-xs leading-5 text-slate-500">
            Authentication and cloud storage will be added later.
          </p>
        </div>
      </div>
    </aside>
  );
}