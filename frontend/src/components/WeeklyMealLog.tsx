import { useEffect, useState } from "react";
import {
  CalendarHeart,
  Coffee,
  Flame,
  Loader2,
  Moon,
  Sun,
  Trash2,
  UtensilsCrossed,
} from "lucide-react";
import { deleteMeal, fetchWeeklyMealLog } from "../lib/api";
import type { LoggedMealRecord, MealType, WeeklyMealDay } from "../lib/types";

interface Props {
  userId: string;
  refreshKey: number;
  onLogMealClick?: () => void;
  onMealDeleted?: () => void;
}

const MEAL_TYPE_STYLE: Record<
  MealType,
  { label: string; badgeClass: string; icon: typeof Sun }
> = {
  breakfast: {
    label: "Nashta · Breakfast",
    badgeClass: "bg-amber-100 text-amber-800 border border-amber-200",
    icon: Coffee,
  },
  lunch: {
    label: "Dopehar · Lunch",
    badgeClass: "bg-orange-100 text-orange-800 border border-orange-200",
    icon: Sun,
  },
  snack: {
    label: "Chai & Snacks",
    badgeClass: "bg-rose-100 text-rose-800 border border-rose-200",
    icon: Coffee,
  },
  dinner: {
    label: "Raat · Dinner",
    badgeClass: "bg-emerald-100 text-emerald-800 border border-emerald-200",
    icon: Moon,
  },
};

function formatDayHeading(isoDate: string, isToday: boolean): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const formatted = d.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return isToday ? `${formatted} · Today` : formatted;
}

function formatMealTime(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function WeeklyMealLog({ userId, refreshKey, onLogMealClick, onMealDeleted }: Props) {
  const [days, setDays] = useState<WeeklyMealDay[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading((prev) => (days.length === 0 ? true : prev));
    setError(null);
    fetchWeeklyMealLog(userId, 7)
      .then((res) => {
        if (active) setDays(res.days);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load weekly meal log");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, refreshKey]);

  const handleDeleteMeal = async (mealId: string) => {
    setDeletingId(mealId);
    setError(null);
    try {
      await deleteMeal(userId, mealId);
      setDays((prev) =>
        prev.map((day) => {
          const remaining = day.meals.filter((m) => m.id !== mealId);
          if (remaining.length === day.meals.length) return day;
          return {
            ...day,
            meals: remaining,
            meal_count: remaining.length,
            total_calories: Math.round(remaining.reduce((s, m) => s + m.total_calories, 0) * 10) / 10,
            total_protein_g: Math.round(remaining.reduce((s, m) => s + m.total_protein_g, 0) * 10) / 10,
            total_carbs_g: Math.round(remaining.reduce((s, m) => s + m.total_carbs_g, 0) * 10) / 10,
            total_fat_g: Math.round(remaining.reduce((s, m) => s + m.total_fat_g, 0) * 10) / 10,
            total_fiber_g: Math.round(remaining.reduce((s, m) => s + m.total_fiber_g, 0) * 10) / 10,
            total_iron_mg: Math.round(remaining.reduce((s, m) => s + m.total_iron_mg, 0) * 100) / 100,
          };
        })
      );
      onMealDeleted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete meal log");
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex h-48 items-center justify-center rounded-2xl border border-stone-200 bg-white text-stone-500 shadow-sm">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-amber-600" />
        Setting the table for this week&apos;s meal diary...
      </div>
    );
  }

  const todayIso = days.length ? days[days.length - 1].date : "";
  const orderedDays = [...days].reverse();
  const visibleDays =
    selectedDate === "all" ? orderedDays : orderedDays.filter((d) => d.date === selectedDate);

  const totalMeals = days.reduce((s, d) => s + d.meal_count, 0);
  const activeDays = days.filter((d) => d.meal_count > 0);
  const avgCalories = activeDays.length
    ? Math.round(activeDays.reduce((s, d) => s + d.total_calories, 0) / activeDays.length)
    : 0;
  const avgProtein = activeDays.length
    ? Math.round(activeDays.reduce((s, d) => s + d.total_protein_g, 0) / activeDays.length)
    : 0;

  return (
    <div className="space-y-6">
      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          {error}
        </p>
      )}

      {/* Weekly Food Diary Summary Banner */}
      <div className="rounded-3xl border border-amber-200/80 bg-gradient-to-br from-amber-50 via-white to-orange-50 p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
              <CalendarHeart className="h-3.5 w-3.5" />
              Current 7-Day Kitchen Diary
            </div>
            <h2 className="font-display mt-2 text-2xl font-bold text-stone-900">
              Every Plate This Week
            </h2>
            <p className="mt-1 text-sm text-stone-600">
              A complete day-by-day log of every nashta, lunch, chai break, and dinner you&apos;ve logged.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-2xl border border-stone-200/80 bg-white px-4 py-3 text-center shadow-xs">
              <div className="text-[11px] font-medium text-stone-500">Meals Logged</div>
              <div className="mt-0.5 text-xl font-bold text-stone-900">{totalMeals}</div>
            </div>
            <div className="rounded-2xl border border-stone-200/80 bg-white px-4 py-3 text-center shadow-xs">
              <div className="text-[11px] font-medium text-stone-500">Avg / Day</div>
              <div className="mt-0.5 text-xl font-bold text-orange-600">{avgCalories} kcal</div>
            </div>
            <div className="rounded-2xl border border-stone-200/80 bg-white px-4 py-3 text-center shadow-xs">
              <div className="text-[11px] font-medium text-stone-500">Avg Protein</div>
              <div className="mt-0.5 text-xl font-bold text-emerald-700">{avgProtein}g</div>
            </div>
          </div>
        </div>

        {/* Day Filter Pills */}
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate("all")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              selectedDate === "all"
                ? "bg-stone-900 text-white shadow-xs"
                : "border border-stone-200 bg-white text-stone-600 hover:border-amber-300 hover:text-stone-900"
            }`}
          >
            All 7 Days ({totalMeals})
          </button>
          {orderedDays.map((d) => {
            const isToday = d.date === todayIso;
            const shortLabel = new Date(`${d.date}T00:00:00Z`).toLocaleDateString("en-US", {
              weekday: "short",
              day: "numeric",
              timeZone: "UTC",
            });
            return (
              <button
                key={d.date}
                type="button"
                onClick={() => setSelectedDate(d.date)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  selectedDate === d.date
                    ? "bg-orange-600 text-white shadow-xs"
                    : "border border-stone-200 bg-white text-stone-600 hover:border-orange-300 hover:text-stone-900"
                }`}
              >
                {isToday ? `Today (${d.meal_count})` : `${shortLabel} (${d.meal_count})`}
              </button>
            );
          })}
        </div>
      </div>

      {/* Day-by-Day Meal Cards */}
      <div className="space-y-5">
        {visibleDays.map((day) => {
          const isToday = day.date === todayIso;
          return (
            <section
              key={day.date}
              className="rounded-3xl border border-stone-200/90 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-3.5">
                <div className="flex items-center gap-2.5">
                  <h3 className="font-display text-lg font-bold text-stone-900">
                    {formatDayHeading(day.date, isToday)}
                  </h3>
                  <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-semibold text-stone-600">
                    {day.meal_count} {day.meal_count === 1 ? "meal" : "meals"}
                  </span>
                </div>

                {day.meal_count > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                    <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-1 text-orange-700 border border-orange-200/70">
                      <Flame className="h-3.5 w-3.5" />
                      {Math.round(day.total_calories)} kcal
                    </span>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700 border border-emerald-200/70">
                      {Math.round(day.total_protein_g)}g protein
                    </span>
                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-800 border border-amber-200/70">
                      {day.total_iron_mg.toFixed(1)}mg iron
                    </span>
                    <span className="rounded-full bg-stone-100 px-2.5 py-1 text-stone-700">
                      {Math.round(day.total_fiber_g)}g fiber
                    </span>
                  </div>
                )}
              </div>

              {day.meals.length === 0 ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-stone-200 bg-stone-50/70 px-4 py-5 text-sm text-stone-500">
                  <div className="flex items-center gap-2.5">
                    <UtensilsCrossed className="h-4 w-4 text-stone-400" />
                    No meals logged on this day yet.
                  </div>
                  {onLogMealClick && (
                    <button
                      type="button"
                      onClick={onLogMealClick}
                      className="rounded-xl bg-orange-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-orange-500"
                    >
                      + Log a Meal
                    </button>
                  )}
                </div>
              ) : (
                <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {day.meals.map((meal) => (
                    <MealDiaryCard
                      key={meal.id}
                      meal={meal}
                      deleting={deletingId === meal.id}
                      onDelete={handleDeleteMeal}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function MealDiaryCard({
  meal,
  deleting,
  onDelete,
}: {
  meal: LoggedMealRecord;
  deleting: boolean;
  onDelete: (mealId: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const style = MEAL_TYPE_STYLE[meal.meal_type] || MEAL_TYPE_STYLE.lunch;
  const Icon = style.icon;
  const timeLabel = formatMealTime(meal.logged_at);

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-[#FCF9F4] p-4 transition hover:border-amber-300 hover:shadow-xs">
      <div>
        <div className="flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${style.badgeClass}`}
          >
            <Icon className="h-3 w-3" />
            {style.label}
          </span>
          <div className="flex items-center gap-1.5">
            {timeLabel && <span className="text-[11px] font-medium text-stone-400">{timeLabel}</span>}
            {confirming ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => onDelete(meal.id)}
                  className="rounded-lg bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {deleting ? "Deleting..." : "Delete"}
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirming(false)}
                  className="rounded-lg border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-600 hover:bg-stone-100 disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirming(true)}
                aria-label="Delete meal log"
                title="Delete meal log"
                className="rounded-lg p-1 text-stone-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
              >
                {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 flex items-start gap-3">
          {meal.image_url && (
            <img
              src={meal.image_url}
              alt={meal.raw_input || "Logged meal"}
              className="h-14 w-14 shrink-0 rounded-xl border border-stone-200 object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <h4 className="text-sm font-bold leading-snug text-stone-900">
              {meal.raw_input || "Home-cooked Pakistani Meal"}
            </h4>
            {meal.input_mode && (
              <span className="mt-1 inline-block text-[10px] font-medium uppercase tracking-wider text-stone-400">
                Logged via {meal.input_mode.replace("_", " ")}
              </span>
            )}
          </div>
        </div>

        {meal.meal_items && meal.meal_items.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {meal.meal_items.map((item, idx) => (
              <span
                key={item.id || `${meal.id}-item-${idx}`}
                className="rounded-lg border border-stone-200 bg-white px-2 py-0.5 text-[11px] text-stone-600"
              >
                {item.item_name}
                {item.portion_label ? ` · ${item.portion_label}` : ""}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="mt-4 grid grid-cols-4 gap-1.5 border-t border-stone-200/70 pt-3 text-center text-[11px]">
        <div className="rounded-lg bg-white py-1">
          <div className="text-stone-400">Cal</div>
          <div className="font-bold text-stone-900">{Math.round(meal.total_calories)}</div>
        </div>
        <div className="rounded-lg bg-white py-1">
          <div className="text-stone-400">Pro</div>
          <div className="font-bold text-emerald-700">{Math.round(meal.total_protein_g)}g</div>
        </div>
        <div className="rounded-lg bg-white py-1">
          <div className="text-stone-400">Carbs</div>
          <div className="font-bold text-amber-700">{Math.round(meal.total_carbs_g)}g</div>
        </div>
        <div className="rounded-lg bg-white py-1">
          <div className="text-stone-400">Fat</div>
          <div className="font-bold text-orange-700">{Math.round(meal.total_fat_g)}g</div>
        </div>
      </div>
    </article>
  );
}
