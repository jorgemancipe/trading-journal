"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { createClient } from "../../lib/supabase/client";

export default function SignOutButton() {
  const router = useRouter();

  const [loading, setLoading] =
    useState(false);

  async function handleSignOut() {
    setLoading(true);

    const supabase = createClient();

    const { error } =
      await supabase.auth.signOut({
        scope: "local",
      });

    if (error) {
      console.error(
        "Sign out failed:",
        error
      );

      setLoading(false);
      return;
    }

    router.push("/login");
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={loading}
      className="w-full rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-left text-sm font-medium text-red-300 transition-colors hover:bg-red-500/20 disabled:opacity-50"
    >
      {loading
        ? "Signing out..."
        : "Sign Out"}
    </button>
  );
}