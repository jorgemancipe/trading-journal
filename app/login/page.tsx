"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FormEvent,
  useState,
} from "react";

import { createClient } from "../../lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();

  const [email, setEmail] =
    useState("");

  const [password, setPassword] =
    useState("");

  const [
    showPassword,
    setShowPassword,
  ] = useState(false);

  const [error, setError] =
    useState("");

  const [loading, setLoading] =
    useState(false);

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    setError("");
    setLoading(true);

    try {
      const supabase =
        createClient();

      const {
        error: signInError,
      } =
        await supabase.auth.signInWithPassword({
          email,
          password,
        });

      if (signInError) {
        throw signInError;
      }

      router.push("/dashboard");
      router.refresh();
    } catch (signInFailure) {
      console.error(
        "Sign in failed:",
        signInFailure
      );

      setError(
        signInFailure instanceof Error
          ? signInFailure.message
          : "Unable to sign in."
      );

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
            Welcome back
          </h1>

          <p className="mt-2 text-sm text-slate-400">
            Sign in to your EdgeLog account.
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
              required
              autoComplete="email"
              value={email}
              onChange={(event) =>
                setEmail(
                  event.target.value
                )
              }
              placeholder="you@example.com"
              className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none focus:border-emerald-500"
            />
          </label>

          <div>
            <label
              htmlFor="login-password"
              className="block text-sm font-medium"
            >
              Password
            </label>

            <div className="relative mt-2">
              <input
                id="login-password"
                type={
                  showPassword
                    ? "text"
                    : "password"
                }
                required
                autoComplete="current-password"
                value={password}
                onChange={(event) =>
                  setPassword(
                    event.target.value
                  )
                }
                placeholder="Your password"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 pr-20 text-white outline-none focus:border-emerald-500"
              />

              <button
                type="button"
                aria-controls="login-password"
                aria-pressed={showPassword}
                aria-label="Show password"
                onClick={() =>
                  setShowPassword(
                    (current) =>
                      !current
                  )
                }
                className="absolute inset-y-0 right-3 my-auto h-fit rounded-md px-2 py-1 text-sm font-semibold text-emerald-400 hover:text-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-400"
              >
                {showPassword
                  ? "Hide"
                  : "Show"}
              </button>
            </div>

            <div className="mt-3 flex justify-end">
              <Link
                href="/forgot-password"
                className="text-sm font-semibold text-emerald-400 hover:text-emerald-300"
              >
                Forgot password?
              </Link>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-emerald-400 px-4 py-3 font-bold text-slate-950 hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading
              ? "Signing in..."
              : "Sign In"}
          </button>

          <p className="text-center text-sm text-slate-400">
            Don&apos;t have an account?{" "}

            <Link
              href="/register"
              className="font-semibold text-emerald-400 hover:text-emerald-300"
            >
              Create account
            </Link>
          </p>
        </form>
      </div>
    </main>
  );
}
