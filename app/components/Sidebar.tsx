"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export default function Sidebar() {
  const pathname = usePathname();

  const linkClass = (href: string) =>
    `block w-full text-left px-4 py-3 rounded-lg transition-colors ${
      pathname === href
        ? "bg-slate-800 text-white"
        : "text-white hover:bg-slate-800"
    }`;

  return (
    <aside className="w-64 bg-slate-900 border-r border-slate-800 min-h-screen text-white">
      <div className="p-6">
        <h1 className="text-2xl font-bold text-emerald-400">
          EdgeLog
        </h1>

        <p className="text-xs text-slate-400 mt-1">
          Trading Journal
        </p>
      </div>

      <nav className="px-4 space-y-2">
        <Link href="/dashboard" className={linkClass("/dashboard")}>
          Dashboard
        </Link>

        <Link href="/trades" className={linkClass("/trades")}>
          Trades
        </Link>

        <button
          type="button"
          className="w-full text-left px-4 py-3 rounded-lg text-slate-400 cursor-default"
        >
          Journal
        </button>

        <button
          type="button"
          className="w-full text-left px-4 py-3 rounded-lg text-slate-400 cursor-default"
        >
          Analytics
        </button>

        <button
          type="button"
          className="w-full text-left px-4 py-3 rounded-lg text-slate-400 cursor-default"
        >
          Playbooks
        </button>

        <button
          type="button"
          className="w-full text-left px-4 py-3 rounded-lg text-slate-400 cursor-default"
        >
          Settings
        </button>
      </nav>
    </aside>
  );
}
