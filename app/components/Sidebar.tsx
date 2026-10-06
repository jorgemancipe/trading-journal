"use client";

export default function Sidebar() {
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
        <button className="w-full text-left px-4 py-3 rounded-lg bg-slate-800 hover:bg-slate-700">
          Dashboard
        </button>

        <button className="w-full text-left px-4 py-3 rounded-lg hover:bg-slate-800">
          Trades
        </button>

        <button className="w-full text-left px-4 py-3 rounded-lg hover:bg-slate-800">
          Journal
        </button>

        <button className="w-full text-left px-4 py-3 rounded-lg hover:bg-slate-800">
          Analytics
        </button>

        <button className="w-full text-left px-4 py-3 rounded-lg hover:bg-slate-800">
          Playbooks
        </button>

        <button className="w-full text-left px-4 py-3 rounded-lg hover:bg-slate-800">
          Settings
        </button>
      </nav>
    </aside>
  );
}
