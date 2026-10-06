"use client";

import { useState } from "react";

type Props = {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
};

export default function CollapsibleSection({
  title,
  children,
  defaultOpen = false,
}: Props) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-950">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-5 py-4 bg-slate-900 hover:bg-slate-800 transition-colors"
      >
        <span className="font-semibold text-white">
          {title}
        </span>

        <span className="text-slate-400">
          {open ? "▼" : "▶"}
        </span>
      </button>

      {open && (
        <div className="p-4">
          {children}
        </div>
      )}
    </div>
  );
}