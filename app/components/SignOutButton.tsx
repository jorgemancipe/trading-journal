"use client";

import { useState } from "react";

import { createClient } from "../../lib/supabase/client";

export default function SignOutButton() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSignOut() {
    if (loading) return;

    setLoading(true);
    setError("");

    try {
      const supabase = createClient();

      const { error: signOutError } =
        await supabase.auth.signOut({
          scope: "local",
        });

      if (signOutError) {
        throw signOutError;
      }

      window.location.replace("/login");
    } catch (signOutFailure) {
      console.error(
        "Sign out failed:",
        signOutFailure
      );

      setError(
        signOutFailure instanceof Error
          ? signOutFailure.message
          : "Sign out failed."
      );

      setLoading(false);
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleSignOut}
        disabled={loading}
        className="w-full rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-left text-sm font-medium text-red-300 transition-colors hover:bg-red-500/20 disabled:cursor-wait disabled:opacity-50"
      >
        {loading
          ? "Signing out..."
          : "Sign Out"}
      </button>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-xs text-red-300">
          {error}
        </div>
      )}
    </div>
  );
}