"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { createClient } from "../../lib/supabase/client";
import SignOutButton from "./SignOutButton";
import SchwabReminder from "./SchwabReminder";
const TEST_SUPABASE_HOST =
  "jtzpalufdlhiqrwqzruj.supabase.co";

function getEnvironmentLabel(): string {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL;

  if (!url) {
    return "UNVERIFIED ENVIRONMENT";
  }

  try {
    const hostname = new URL(url).hostname;

    if (hostname === TEST_SUPABASE_HOST) {
      return "TEST ENVIRONMENT";
    }

    return "PRODUCTION";
  } catch {
    return "UNVERIFIED ENVIRONMENT";
  }
}
const navigation = [
  { name: "Dashboard", href: "/dashboard" },
  { name: "Trades", href: "/trades" },
  { name: "Journal", href: "/journal" },
  { name: "Analytics", href: "/analytics" },
  { name: "Playbooks", href: "/playbooks" },
  { name: "Settings", href: "/settings" },
];

const publicRoutes = [
  "/login",
  "/register",
  "/forgot-password",
  "/update-password",
];

function getDisplayName(
  metadata: Record<string, unknown>
) {
  const firstName = String(
    metadata.first_name || ""
  ).trim();

  const lastName = String(
    metadata.last_name || ""
  ).trim();

  if (firstName && lastName) {
    return `${firstName} ${lastName
      .charAt(0)
      .toUpperCase()}.`;
  }

  if (firstName) {
    return firstName;
  }

  const existingName = String(
    metadata.full_name ||
      metadata.name ||
      ""
  ).trim();

  return existingName;
}

export default function Sidebar() {
  const pathname = usePathname();

  const [email, setEmail] =
    useState("");

  const [
    displayName,
    setDisplayName,
  ] = useState("");

  const isPublicRoute =
    publicRoutes.some(
      (route) =>
        pathname === route ||
        pathname.startsWith(
          `${route}/`
        )
    );

  useEffect(() => {
  if (isPublicRoute) {
    return;
  }

    let cancelled = false;

    const supabase =
      createClient();

    async function loadUser() {
      const {
        data: { user },
      } =
        await supabase.auth.getUser();

      if (cancelled) return;

      if (!user) {
        setEmail("");
        setDisplayName("");
        return;
      }

      setEmail(user.email || "");

      const metadata =
        user.user_metadata || {};

      setDisplayName(
        getDisplayName(metadata)
      );
    }

    void loadUser();

    const {
      data: { subscription },
    } =
      supabase.auth.onAuthStateChange(
        (_event, session) => {
          if (!session?.user) {
            setEmail("");
            setDisplayName("");
            return;
          }

          setEmail(
            session.user.email || ""
          );

          const metadata =
            session.user
              .user_metadata || {};

          setDisplayName(
            getDisplayName(metadata)
          );
        }
      );

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [isPublicRoute]);

  if (isPublicRoute) {
    return null;
  }

  function isActive(
    href: string
  ) {
    return (
      pathname === href ||
      pathname.startsWith(
        `${href}/`
      )
    );
  }

  function linkClass(
    href: string
  ) {
    return [
      "block w-full rounded-xl px-4 py-3 text-left text-sm font-medium",
      "transition-colors",
      isActive(href)
        ? "bg-emerald-400 text-slate-950"
        : "text-slate-300 hover:bg-slate-800 hover:text-white",
    ].join(" ");
  }

  const accountLabel =
    displayName ||
    email ||
    "Authenticated user";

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
        {navigation.map(
          (item) => (
            <Link
              key={item.href}
              href={item.href}
              className={linkClass(
                item.href
              )}
              aria-current={
                isActive(item.href)
                  ? "page"
                  : undefined
              }
            >
              {item.name}
            </Link>
          )
        )}
      </nav>

      <SchwabReminder />

      <div className="mt-auto space-y-3 border-t border-slate-800 p-4">
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
            Signed in as
          </div>

          <div
            className="mt-2 truncate text-sm font-semibold text-white"
            title={accountLabel}
          >
            {accountLabel}
          </div>

          {displayName &&
            email && (
              <div className="mt-1 break-all text-xs text-slate-400">
                {email}
              </div>
            )}

          <div className="mt-3 inline-flex rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-400">
            Cloud account
          </div>
        </div>

        <SignOutButton />

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500">
            EdgeLog
          </div>

          <div className="mt-1 text-sm font-medium text-white">
            {getEnvironmentLabel()}
          </div>

          <p className="mt-2 text-xs leading-5 text-slate-500">
            Authentication connected.
            User data is isolated by
            account with cloud storage
            and local safety fallbacks.
          </p>
        </div>
      </div>
    </aside>
  );
}