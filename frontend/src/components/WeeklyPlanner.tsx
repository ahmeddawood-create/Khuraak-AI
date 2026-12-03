import { useEffect, useRef, useState } from "react";
import { Calendar, Loader2, RefreshCw, ShoppingBag, Sparkles } from "lucide-react";
import { fetchLatestPlan, generateWeeklyPlan, swapPlannedMeal, updateGroceryList } from "../lib/api";
import { setCachedLatestPlan } from "../lib/offlineStorage";
import type { WeeklyPlanResponse } from "../lib/types";

interface Props {
  userId: string;
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function WeeklyPlanner({ userId }: Props) {
  const [plan, setPlan] = useState<WeeklyPlanResponse | null>(null);
  const [budget, setBudget] = useState(6500);
  const [cookingDays, setCookingDays] = useState(4);
  const [goal, setGoal] = useState("Higher protein & iron using home-cooked Pakistani meals");
  const [dislikes, setDislikes] = useState("Karelay, Tinda");
  const [loading, setLoading] = useState(false);
  const [swappingId, setSwappingId] = useState<string | null>(null);
  const swappingLockRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchLatestPlan(userId)
      .then((res) => {
        if (res.plan) setPlan(res.plan);
      })
      .catch(() => {});
  }, [userId]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await generateWeeklyPlan({
        user_id: userId,
        budget_pkr: budget,
        cooking_days_per_week: cookingDays,
        goal,
        dislikes: dislikes
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setPlan(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate weekly plan");
    } finally {
      setLoading(false);
    }
  };

  const handleSwap = async (mealId?: string) => {
    if (!mealId || swappingLockRef.current || swappingId !== null || loading) return;
    swappingLockRef.current = true;
    setSwappingId(mealId);
    setError(null);
    try {
      const updated = await swapPlannedMeal(userId, mealId, "Want a different dish");
      setPlan((prev) => {
        if (!prev) return null;
        const nextPlan: WeeklyPlanResponse = {
          ...prev,
          meals: prev.meals.map((m) => (m.id === mealId ? updated.slot : m)),
          grocery_list: updated.grocery_list,
        };
        setCachedLatestPlan(userId, { plan: nextPlan });
        return nextPlan;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Swap failed");
    } finally {
      swappingLockRef.current = false;
      setSwappingId(null);
    }
  };

  const handleToggleGrocery = async (idx: number) => {
    if (!plan) return;
    const nextList = plan.grocery_list.map((item, i) =>
      i === idx ? { ...item, checked: !item.checked } : item
    );
    const nextPlan: WeeklyPlanResponse = { ...plan, grocery_list: nextList };
    setPlan(nextPlan);
    try {
      await updateGroceryList(userId, plan.plan_id, nextList, nextPlan);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save grocery checklist");
    }
  };

  return (
    <div className="space-y-6">
      {/* Q&A Form */}
      <form
        onSubmit={handleGenerate}
        className="grid gap-4 rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm sm:grid-cols-4"
      >
        <div>
          <label className="block text-xs font-medium text-stone-600">Weekly Budget (PKR)</label>
          <input
            type="number"
            value={budget}
            onChange={(e) => setBudget(Number(e.target.value))}
            className="mt-1 w-full rounded-xl border border-stone-300 bg-[#FCF9F4] px-3 py-2 text-sm text-stone-900 focus:border-orange-500 focus:bg-white focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600">Cooking Days / Week</label>
          <input
            type="number"
            min={1}
            max={7}
            value={cookingDays}
            onChange={(e) => setCookingDays(Number(e.target.value))}
            className="mt-1 w-full rounded-xl border border-stone-300 bg-[#FCF9F4] px-3 py-2 text-sm text-stone-900 focus:border-orange-500 focus:bg-white focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600">Goal</label>
          <input
            type="text"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            className="mt-1 w-full rounded-xl border border-stone-300 bg-[#FCF9F4] px-3 py-2 text-sm text-stone-900 focus:border-orange-500 focus:bg-white focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600">Dislikes (comma separated)</label>
          <input
            type="text"
            value={dislikes}
            onChange={(e) => setDislikes(e.target.value)}
            className="mt-1 w-full rounded-xl border border-stone-300 bg-[#FCF9F4] px-3 py-2 text-sm text-stone-900 focus:border-orange-500 focus:bg-white focus:outline-none"
          />
        </div>
        <div className="sm:col-span-4">
          <button
            type="submit"
            disabled={loading || swappingId !== null}
            className="flex items-center gap-2 rounded-2xl bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-orange-500 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {loading ? "Generating Ghar Ka Khana Plan..." : "Generate Next Week's Plan & PKR Grocery List"}
          </button>
        </div>
      </form>

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</p>
      )}

      {plan && (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* 7-Day Grid */}
          <div className="space-y-3 lg:col-span-2">
            <h2 className="font-display flex items-center gap-2 text-lg font-bold text-stone-900">
              <Calendar className="h-4 w-4 text-orange-600" />
              7-Day Plan (Week of {plan.week_start})
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {DAY_NAMES.map((dayName, dayIdx) => {
                const dayMeals = plan.meals.filter((m) => m.day_index === dayIdx);
                return (
                  <div key={dayName} className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-sm">
                    <div className="font-display mb-2.5 text-base font-bold text-orange-700">{dayName}</div>
                    <div className="space-y-2">
                      {dayMeals.map((m) => (
                        <div key={m.id || `${dayIdx}-${m.meal_type}`} className="rounded-2xl border border-stone-200/70 bg-[#FCF9F4] p-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold uppercase tracking-wide text-stone-500">{m.meal_type}</span>
                            <div className="flex items-center gap-1.5">
                              {m.is_leftover && (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                  Leftover Batch
                                </span>
                              )}
                              {m.id && (
                                <button
                                  type="button"
                                  onClick={() => handleSwap(m.id)}
                                  disabled={swappingId !== null || loading}
                                  className="flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-stone-700 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <RefreshCw className={`h-3 w-3 ${swappingId === m.id ? "animate-spin" : ""}`} />
                                  Swap
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="mt-1 font-semibold text-stone-900">{m.dish_name}</div>
                          <div className="mt-1 text-[11px] text-stone-500">
                            ~{Math.round(m.est_calories)} kcal · {Math.round(m.est_protein_g)}g pro
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* PKR Grocery List */}
          <div className="rounded-3xl border border-stone-200/90 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display flex items-center gap-2 text-lg font-bold text-stone-900">
                <ShoppingBag className="h-4 w-4 text-orange-600" />
                PKR Grocery List
              </h2>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200">
                Est. PKR {plan.grocery_list.reduce((sum, g) => sum + (g.est_pkr || 0), 0).toLocaleString()}
              </span>
            </div>
            <div className="space-y-2 text-xs">
              {plan.grocery_list.map((g, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => void handleToggleGrocery(idx)}
                  className={`flex w-full items-center justify-between rounded-2xl border border-stone-200/70 bg-[#FCF9F4] p-3 text-left transition hover:bg-amber-50/70 ${
                    g.checked ? "opacity-50 line-through" : ""
                  }`}
                >
                  <div>
                    <div className="font-semibold text-stone-900">{g.item}</div>
                    <div className="text-stone-500">
                      {g.category} · {g.qty}
                    </div>
                  </div>
                  <div className="font-bold text-emerald-700">PKR {g.est_pkr}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
