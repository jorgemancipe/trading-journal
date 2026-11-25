"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import SignOutButton from "./SignOutButton";

const navigation = [
  {
    name: "Dashboard",
    href: "/dashboard",
  },
  {
    name: "Trades",
    href: "/trades",
  },
  {
    name: "Journal",
    href: "/journal",
  },
  {
    name: "Analytics",
    href: "/analytics",
  },
  {
    name: "Playbooks",
    href: "/playbooks",
  },
  {
    name: "Settings",
    href: "/settings",
  },
];

export default function Sidebar() {
  const pathname = usePathname();

  function isActive(href: string) {
    return (
      pathname === href ||
      pathname.startsWith(`${href}/`)
    );
  }

  function linkClass(href: string) {
    const active = isActive(href);

    return [
      "block w-full rounded-xl px-4 py-3",
      "text-left text-sm font-medium",
      "transition-colors",
      active
        ? "bg-emerald-400 text-slate-950"
        : "text-slate-300 hover:bg-slate-800 hover:text-white",
    ].join(" ");
  }

  return (
    <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col border-r border-slate-800 bg-[#0a0f18] text-white">
      <div className="border-b border-slate-800 p-5">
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
        className="space-y-1 p-4"
        aria-label="Primary navigation"
      >
        {navigation.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={linkClass(item.href)}
            aria-current={
              isActive(item.href)
                ? "page"
                : undefined
            }
          >
            {item.name}
          </Link>
        ))}
      </nav>

      <div className="mt-auto space-y-3 border-t border-slate-800 p-4">
        <SignOutButton />

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500">
            EdgeLog
          </div>

          <div className="mt-1 text-sm font-medium text-white">
            Local Development
          </div>

          <p className="mt-2 text-xs leading-5 text-slate-500">
            Authentication connected.
            Trading data is still stored
            locally during migration.
          </p>
        </div>
      </div>
    </aside>
  );
}