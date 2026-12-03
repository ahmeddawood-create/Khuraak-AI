import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  ChefHat,
  CloudUpload,
  Database,
  LayoutGrid,
  Loader2,
  LogOut,
  PlusCircle,
  User,
  WifiOff,
} from "lucide-react";
import { AuthScreen } from "./components/AuthScreen";
import { MealLogger } from "./components/MealLogger";
import { NutrientDashboard } from "./components/NutrientDashboard";
import { ProfileSettings } from "./components/ProfileSettings";
import { WeeklyMealLog } from "./components/WeeklyMealLog";
import { WeeklyPlanner } from "./components/WeeklyPlanner";
import {
  fetchCurrentUser,
  getStoredSession,
  isBrowserOnline,
  logoutUser,
  seedDemoWeek,
  setOnUnauthorizedHandler,
  syncPendingOperations,
} from "./lib/api";
import { getPendingCount, subscribeQueueChanges } from "./lib/offlineStorage";
import type { AuthSession } from "./lib/types";

type Tab = "dashboard" | "week" | "log" | "planner" | "profile";

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(() => getStoredSession());
  const userId = session?.user.id ?? null;

  const [tab, setTab] = useState<Tab>("dashboard");
  const [refreshKey, setRefreshKey] = useState(0);
  const [seeding, setSeeding] = useState(false);
  const [seedNote, setSeedNote] = useState<string | null>(null);
  const [online, setOnline] = useState<boolean>(() => isBrowserOnline());
  const [pendingCount, setPendingCount] = useState<number>(() =>
    getPendingCount(session?.user.id)
  );
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  useEffect(() => {
    setOnUnauthorizedHandler(() => {
      setSession(null);
      setSeedNote(null);
      setSyncNote(null);
    });
    return () => setOnUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    if (!session || !isBrowserOnline()) return;
    let active = true;
    fetchCurrentUser()
      .then((freshUser) => {
        if (!active) return;
        setSession((prev) => (prev ? { ...prev, user: freshUser } : prev));
      })
      .catch(() => {
        // 401 is handled by authFetch -> setOnUnauthorizedHandler
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const runSync = useCallback(async () => {
    if (!userId || !isBrowserOnline() || getPendingCount(userId) === 0) return;
    setSyncing(true);
    setSyncNote(null);
    try {
      const res = await syncPendingOperations(userId);
      setPendingCount(res.remaining);
      if (res.synced > 0) {
        setSyncNote(
          `Synced ${res.synced} offline ${res.synced === 1 ? "change" : "changes"} to Supabase!`
        );
        setRefreshKey((k) => k + 1);
      }
    } finally {
      setSyncing(false);
    }
  }, [userId]);

  useEffect(() => {
    setPendingCount(getPendingCount(userId ?? undefined));
    const unsubscribe = subscribeQueueChanges(() => {
      setPendingCount(getPendingCount(userId ?? undefined));
    });

    const handleOnline = () => {
      setOnline(true);
      void runSync();
    };
    const handleOffline = () => {
      setOnline(false);
      setSyncNote(null);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    if (userId && isBrowserOnline() && getPendingCount(userId) > 0) {
      void runSync();
    }

    return () => {
      unsubscribe();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [runSync, userId]);

  const handleSeedDemo = async () => {
    if (!userId) return;
    setSeeding(true);
    setSeedNote(null);
    try {
      const res = await seedDemoWeek(userId);
      setSeedNote(`Loaded ${res.meals_inserted} Pakistani meals!`);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setSeedNote(err instanceof Error ? err.message : "Seed failed");
    } finally {
      setSeeding(false);
    }
  };

  const handleLogout = () => {
    logoutUser();
    setSession(null);
    setTab("dashboard");
    setSeedNote(null);
    setSyncNote(null);
  };

  if (!session || !userId) {
    return (
      <AuthScreen
        onAuthenticated={(nextSession) => {
          setSession(nextSession);
          setTab("dashboard");
          setRefreshKey((k) => k + 1);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF6F0] text-stone-900">
      <header className="sticky top-0 z-20 border-b border-amber-200/70 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-sm">
              <ChefHat className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-stone-900">
                Khuraak <span className="text-orange-600">AI</span>
              </h1>
              <p className="text-xs text-stone-500">
                Pakistani Kitchen Diary, Deficiency Radar &amp; Ghar-Ka-Khana Planner
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!online && (
              <span className="flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-medium text-rose-700">
                <WifiOff className="h-3.5 w-3.5" />
                Offline · Saving locally{pendingCount > 0 ? ` (${pendingCount} pending)` : ""}
              </span>
            )}
            {online && syncing && (
              <span className="flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-600" />
                Syncing {pendingCount} to Supabase...
              </span>
            )}
            {online && !syncing && pendingCount > 0 && (
              <button
                type="button"
                onClick={() => void runSync()}
                className="flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
              >
                <CloudUpload className="h-3.5 w-3.5 text-orange-600" />
                Sync {pendingCount} pending
              </button>
            )}
            {syncNote && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
                {syncNote}
              </span>
            )}
            {seedNote && (
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 border border-emerald-200">
                {seedNote}
              </span>
            )}
            <button
              type="button"
              onClick={handleSeedDemo}
              disabled={seeding || !online}
              className="flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
            >
              {seeding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-600" />
              ) : (
                <Database className="h-3.5 w-3.5 text-orange-600" />
              )}
              Load Demo Week
            </button>

            <div className="flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs">
              <User className="h-3.5 w-3.5 text-orange-600" />
              <span className="max-w-[140px] truncate font-medium text-stone-700">
                {session.user.display_name}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                title="Log out"
                className="ml-1 flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-stone-600 transition hover:bg-stone-200/70 hover:text-stone-900"
              >
                <LogOut className="h-3.5 w-3.5" />
                Log out
              </button>
            </div>
          </div>
        </div>

        <nav className="mx-auto flex max-w-6xl flex-wrap gap-2 px-4 pb-3.5">
          {[
            { id: "dashboard" as const, label: "7-Day Heatmap & Fix Day", icon: LayoutGrid },
            { id: "week" as const, label: "Weekly Meal Log", icon: BookOpen },
            { id: "log" as const, label: "Log Meal (Photo / Voice)", icon: PlusCircle },
            { id: "planner" as const, label: "Weekly Planner", icon: CalendarDays },
            { id: "profile" as const, label: "Goals & Taste Memory", icon: User },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition ${
                tab === id
                  ? "bg-orange-600 text-white shadow-sm"
                  : "border border-stone-200 bg-stone-50 text-stone-600 hover:border-amber-300 hover:bg-amber-50/60 hover:text-stone-900"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-7">
        {tab === "dashboard" && (
          <NutrientDashboard
            userId={userId}
            refreshKey={refreshKey}
            onMealLogged={() => setRefreshKey((k) => k + 1)}
          />
        )}
        {tab === "week" && (
          <WeeklyMealLog
            userId={userId}
            refreshKey={refreshKey}
            onLogMealClick={() => setTab("log")}
            onMealDeleted={() => setRefreshKey((k) => k + 1)}
          />
        )}
        {tab === "log" && (
          <MealLogger
            userId={userId}
            onMealSaved={() => {
              setRefreshKey((k) => k + 1);
            }}
          />
        )}
        {tab === "planner" && <WeeklyPlanner userId={userId} />}
        {tab === "profile" && (
          <ProfileSettings
            userId={userId}
            onProfileSaved={() => setRefreshKey((k) => k + 1)}
          />
        )}
      </main>
    </div>
  );
}
