import { useState } from "react";
import {
  BookOpen,
  CalendarDays,
  ChefHat,
  Database,
  LayoutGrid,
  Loader2,
  PlusCircle,
  User,
} from "lucide-react";
import { MealLogger } from "./components/MealLogger";
import { NutrientDashboard } from "./components/NutrientDashboard";
import { ProfileSettings } from "./components/ProfileSettings";
import { WeeklyMealLog } from "./components/WeeklyMealLog";
import { WeeklyPlanner } from "./components/WeeklyPlanner";
import { DEMO_USER_ID, seedDemoWeek } from "./lib/api";

type Tab = "dashboard" | "week" | "log" | "planner" | "profile";

export default function App() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [refreshKey, setRefreshKey] = useState(0);
  const [seeding, setSeeding] = useState(false);
  const [seedNote, setSeedNote] = useState<string | null>(null);

  const handleSeedDemo = async () => {
    setSeeding(true);
    setSeedNote(null);
    try {
      const res = await seedDemoWeek(DEMO_USER_ID);
      setSeedNote(`Loaded ${res.meals_inserted} Pakistani meals!`);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setSeedNote(err instanceof Error ? err.message : "Seed failed");
    } finally {
      setSeeding(false);
    }
  };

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

          <div className="flex items-center gap-3">
            {seedNote && (
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 border border-emerald-200">
                {seedNote}
              </span>
            )}
            <button
              type="button"
              onClick={handleSeedDemo}
              disabled={seeding}
              className="flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
            >
              {seeding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-600" />
              ) : (
                <Database className="h-3.5 w-3.5 text-orange-600" />
              )}
              Load Demo Week
            </button>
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
        {tab === "dashboard" && <NutrientDashboard userId={DEMO_USER_ID} refreshKey={refreshKey} />}
        {tab === "week" && (
          <WeeklyMealLog
            userId={DEMO_USER_ID}
            refreshKey={refreshKey}
            onLogMealClick={() => setTab("log")}
            onMealDeleted={() => setRefreshKey((k) => k + 1)}
          />
        )}
        {tab === "log" && (
          <MealLogger
            userId={DEMO_USER_ID}
            onMealSaved={() => {
              setRefreshKey((k) => k + 1);
            }}
          />
        )}
        {tab === "planner" && <WeeklyPlanner userId={DEMO_USER_ID} />}
        {tab === "profile" && (
          <ProfileSettings
            userId={DEMO_USER_ID}
            onProfileSaved={() => setRefreshKey((k) => k + 1)}
          />
        )}
      </main>
    </div>
  );
}
