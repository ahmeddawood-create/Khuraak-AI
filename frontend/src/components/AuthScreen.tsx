import { useState, type FormEvent } from "react";
import { ChefHat, Loader2, Lock, Mail, ShieldCheck, Sparkles, UserPlus, LogIn } from "lucide-react";
import { demoLogin, loginUser, registerUser } from "../lib/api";
import type { AuthSession } from "../lib/types";

interface Props {
  onAuthenticated: (session: AuthSession) => void;
}

export function AuthScreen({ onAuthenticated }: Props) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const handleDemoLogin = async () => {
    setError(null);
    setInfoMessage(null);
    setDemoLoading(true);
    try {
      const res = await demoLogin();
      if (res.access_token && res.user) {
        onAuthenticated({
          access_token: res.access_token,
          refresh_token: res.refresh_token,
          user: res.user,
        });
        return;
      }
      setError("Unable to start demo session.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Demo login failed");
    } finally {
      setDemoLoading(false);
    }
  };

  const switchMode = (nextMode: "login" | "register") => {
    setMode(nextMode);
    setError(null);
    setInfoMessage(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setLoading(true);

    try {
      if (mode === "register") {
        const res = await registerUser({
          email: email.trim(),
          password,
          display_name: displayName.trim(),
        });
        if (res.access_token && res.user) {
          onAuthenticated({
            access_token: res.access_token,
            refresh_token: res.refresh_token,
            user: res.user,
          });
          return;
        }
        if (res.requires_email_confirmation) {
          setInfoMessage(
            res.message ||
              "Account created! Please confirm your email address, then log in."
          );
          setMode("login");
          return;
        }
        setError("Registration completed, but no active session was returned. Please log in.");
      } else {
        const res = await loginUser({
          email: email.trim(),
          password,
        });
        if (res.access_token && res.user) {
          onAuthenticated({
            access_token: res.access_token,
            refresh_token: res.refresh_token,
            user: res.user,
          });
          return;
        }
        setError("Unable to log in. Please check your credentials.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF6F0] px-4 py-10 text-stone-900">
      <div className="w-full max-w-md rounded-3xl border border-amber-200/80 bg-white p-7 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-sm">
            <ChefHat className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-stone-900">
              Khuraak <span className="text-orange-600">AI</span>
            </h1>
            <p className="text-xs text-stone-500">
              Your private Pakistani nutrition diary &amp; meal planner
            </p>
          </div>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-1.5 rounded-2xl bg-stone-100 p-1">
          <button
            type="button"
            onClick={() => switchMode("login")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
              mode === "login"
                ? "bg-white text-stone-900 shadow-sm"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <LogIn className="h-3.5 w-3.5" />
            Log In
          </button>
          <button
            type="button"
            onClick={() => switchMode("register")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
              mode === "register"
                ? "bg-white text-stone-900 shadow-sm"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            Create Account
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        {infoMessage && (
          <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700">
            {infoMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <div>
              <label
                htmlFor="auth-display-name"
                className="mb-1.5 block text-xs font-semibold text-stone-700"
              >
                Full Name
              </label>
              <input
                id="auth-display-name"
                type="text"
                required
                minLength={1}
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Ayesha Khan"
                className="w-full rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm text-stone-900 outline-none transition focus:border-orange-400 focus:bg-white"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1.5 block text-xs font-semibold text-stone-700"
            >
              Email Address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-stone-200 bg-stone-50 py-2.5 pl-10 pr-3.5 text-sm text-stone-900 outline-none transition focus:border-orange-400 focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1.5 block text-xs font-semibold text-stone-700"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                id="auth-password"
                type="password"
                required
                minLength={mode === "register" ? 6 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "At least 6 characters" : "Enter your password"}
                className="w-full rounded-xl border border-stone-200 bg-stone-50 py-2.5 pl-10 pr-3.5 text-sm text-stone-900 outline-none transition focus:border-orange-400 focus:bg-white"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || demoLoading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-700 disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "register" ? "Create Private Account" : "Log In"}
          </button>
        </form>

        <div className="mt-4">
          <button
            type="button"
            onClick={handleDemoLogin}
            disabled={loading || demoLoading}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:opacity-60"
          >
            {demoLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-orange-600" />
            ) : (
              <Sparkles className="h-4 w-4 text-orange-600" />
            )}
            Try Demo Account (1-Click Pakistani Week)
          </button>
        </div>

        <div className="mt-5 flex items-center gap-2 rounded-xl border border-amber-100 bg-amber-50/60 px-3 py-2 text-[11px] text-stone-600">
          <ShieldCheck className="h-4 w-4 shrink-0 text-orange-600" />
          <span>
            Your meals, nutrition targets, and weekly plans are private to your account.
          </span>
        </div>
      </div>
    </div>
  );
}
