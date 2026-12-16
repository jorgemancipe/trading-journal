"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";

import { createClient } from "../../lib/supabase/client";

export default function ForgotPasswordPage() {
  const [loading, setLoading] =
    useState(false);
  const [message, setMessage] =
    useState("");
  const [error, setError] = useState("");

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    // Read from the form so browser-autofilled emails are always used.
    const email = String(
      new FormData(event.currentTarget).get("email") || ""
    ).trim();

    setLoading(true);
    setMessage("");
    setError("");

    try {
      const supabase = createClient();

      const redirectTo =
        `${window.location.origin}/update-password`;

      const { error: resetError } =
        await supabase.auth.resetPasswordForEmail(
          email,
          {
            redirectTo,
          }
        );

      if (resetError) {
        throw resetError;
      }

      setMessage(
        "If an EdgeLog account exists for this email, check your inbox for the password reset link."
      );
    } catch (resetFailure) {
      console.error(
        "Password reset request failed:",
        resetFailure
      );

      setError(
        resetFailure instanceof Error
          ? resetFailure.message
          : "Unable to send the password reset email."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#070b12] p-6 text-white">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-emerald-400 text-xl font-black text-slate-950">
            E
          </div>

          <h1 className="mt-4 text-3xl font-bold">
            Reset your password
          </h1>

          <p className="mt-2 text-sm text-slate-400">
            Enter the email associated with your
            EdgeLog account.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-6"
        >
          <label className="block">
            <span className="text-sm font-medium">
              Email
            </span>

            <input
              type="email"
              name="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none focus:border-emerald-500"
            />
          </label>

          {message && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm leading-6 text-emerald-300">
              {message}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-emerald-400 px-4 py-3 font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-50"
          >
            {loading
              ? "Sending..."
              : "Send Reset Link"}
          </button>

          <p className="text-center text-sm text-slate-400">
            Remember your password?{" "}
            <Link
              href="/login"
              className="font-semibold text-emerald-400 hover:text-emerald-300"
            >
              Back to sign in
            </Link>
          </p>
        </form>
      </div>
    </main>
  );
}