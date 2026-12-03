import type {
  ClarifierDelta,
  DailyNutrientRow,
  HeatmapResponse,
  InputMode,
  LoggedMealRecord,
  MealItemEstimate,
  MealType,
  RecentMeal,
  UserProfile,
  WeeklyMealDay,
  WeeklyMealLogResponse,
  WeeklyPlanResponse,
} from "./types";

export interface CommitMealPayload {
  user_id: string;
  meal_type: MealType;
  input_mode: InputMode;
  raw_input?: string;
  image_url?: string;
  clarifier_answers: Record<string, string>;
  clarifier_deltas?: ClarifierDelta;
  items: MealItemEstimate[];
}

export type PendingSyncOperation =
  | {
      id: string;
      type: "commit_meal";
      userId: string;
      tempMealId: string;
      createdAt: string;
      payload: CommitMealPayload;
    }
  | {
      id: string;
      type: "delete_meal";
      userId: string;
      mealId: string;
      createdAt: string;
    }
  | {
      id: string;
      type: "save_profile";
      userId: string;
      createdAt: string;
      payload: UserProfile;
    };

const QUEUE_KEY = "khuraak_sync_queue_v1";

const CACHE_KEYS = {
  profile: (userId: string) => `khuraak_cache_profile_v1_${userId}`,
  recentMeals: (userId: string) => `khuraak_cache_recent_meals_v1_${userId}`,
  weeklyLog: (userId: string) => `khuraak_cache_weekly_log_v1_${userId}`,
  heatmap: (userId: string) => `khuraak_cache_heatmap_v1_${userId}`,
  latestPlan: (userId: string) => `khuraak_cache_latest_plan_v1_${userId}`,
};

function hasStorage(): boolean {
  try {
    return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
  } catch {
    return false;
  }
}

function readJson<T>(key: string, fallback: T): T {
  if (!hasStorage()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  if (!hasStorage()) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or serialization errors
  }
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

export function toPktDateStr(input: string | Date = new Date()): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return typeof input === "string" ? input.slice(0, 10) : "";
  }
  return new Date(date.getTime() + PKT_OFFSET_MS).toISOString().slice(0, 10);
}

function todayIsoDate(): string {
  return toPktDateStr(new Date());
}

function generateLocalId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

// --- Queue Listeners ---
type QueueListener = () => void;
const listeners = new Set<QueueListener>();

export function subscribeQueueChanges(listener: QueueListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyQueueListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

// --- Sync Queue Operations ---
export function getSyncQueue(): PendingSyncOperation[] {
  return readJson<PendingSyncOperation[]>(QUEUE_KEY, []);
}

export function setSyncQueue(queue: PendingSyncOperation[]): void {
  writeJson(QUEUE_KEY, queue);
  notifyQueueListeners();
}

export function getPendingCount(userId?: string): number {
  const queue = getSyncQueue();
  if (!userId) return queue.length;
  return queue.filter((op) => op.userId === userId).length;
}

export function enqueueCommitMeal(payload: CommitMealPayload): string {
  const tempMealId = generateLocalId("offline-meal");
  const now = new Date().toISOString();
  const queue = getSyncQueue();
  queue.push({
    id: generateLocalId("op"),
    type: "commit_meal",
    userId: payload.user_id,
    tempMealId,
    createdAt: now,
    payload,
  });
  setSyncQueue(queue);
  applyOptimisticCommitMeal(payload, tempMealId, now);
  return tempMealId;
}

export function enqueueDeleteMeal(userId: string, mealId: string): void {
  const queue = getSyncQueue();
  const pendingCommitIdx = queue.findIndex(
    (op) => op.type === "commit_meal" && op.userId === userId && op.tempMealId === mealId
  );

  if (pendingCommitIdx !== -1) {
    // Meal was created offline and not yet synced: cancel the pending commit instead.
    queue.splice(pendingCommitIdx, 1);
    setSyncQueue(queue);
  } else {
    queue.push({
      id: generateLocalId("op"),
      type: "delete_meal",
      userId,
      mealId,
      createdAt: new Date().toISOString(),
    });
    setSyncQueue(queue);
  }

  applyOptimisticDeleteMeal(userId, mealId);
}

export function enqueueSaveProfile(profile: UserProfile): void {
  const queue = getSyncQueue().filter(
    (op) => !(op.type === "save_profile" && op.userId === profile.id)
  );
  queue.push({
    id: generateLocalId("op"),
    type: "save_profile",
    userId: profile.id,
    createdAt: new Date().toISOString(),
    payload: profile,
  });
  setSyncQueue(queue);
  applyOptimisticSaveProfile(profile);
}

// --- Read Caches ---
export function getCachedProfile(userId: string): UserProfile | null {
  return readJson<UserProfile | null>(CACHE_KEYS.profile(userId), null);
}

export function setCachedProfile(userId: string, profile: UserProfile): void {
  writeJson(CACHE_KEYS.profile(userId), profile);
}

export function getCachedRecentMeals(userId: string): RecentMeal[] | null {
  return readJson<RecentMeal[] | null>(CACHE_KEYS.recentMeals(userId), null);
}

export function setCachedRecentMeals(userId: string, meals: RecentMeal[]): void {
  writeJson(CACHE_KEYS.recentMeals(userId), meals);
}

export function getCachedWeeklyMealLog(userId: string): WeeklyMealLogResponse | null {
  return readJson<WeeklyMealLogResponse | null>(CACHE_KEYS.weeklyLog(userId), null);
}

export function setCachedWeeklyMealLog(userId: string, data: WeeklyMealLogResponse): void {
  writeJson(CACHE_KEYS.weeklyLog(userId), data);
}

export function getCachedHeatmap(userId: string): HeatmapResponse | null {
  return readJson<HeatmapResponse | null>(CACHE_KEYS.heatmap(userId), null);
}

export function setCachedHeatmap(userId: string, data: HeatmapResponse): void {
  writeJson(CACHE_KEYS.heatmap(userId), data);
}

export function getCachedLatestPlan(userId: string): { plan: WeeklyPlanResponse | null } | null {
  return readJson<{ plan: WeeklyPlanResponse | null } | null>(CACHE_KEYS.latestPlan(userId), null);
}

export function setCachedLatestPlan(
  userId: string,
  data: { plan: WeeklyPlanResponse | null }
): void {
  writeJson(CACHE_KEYS.latestPlan(userId), data);
}

// --- Optimistic Cache Updates ---
function computeMealTotals(items: MealItemEstimate[], deltas?: ClarifierDelta) {
  const base = items.reduce(
    (acc, it) => {
      const m = it.multiplier ?? 1;
      return {
        calories: acc.calories + it.calories * m,
        protein_g: acc.protein_g + it.protein_g * m,
        carbs_g: acc.carbs_g + it.carbs_g * m,
        fat_g: acc.fat_g + it.fat_g * m,
        fiber_g: acc.fiber_g + it.fiber_g * m,
        iron_mg: acc.iron_mg + it.iron_mg * m,
        calcium_mg: acc.calcium_mg + it.calcium_mg * m,
        vit_d_mcg: acc.vit_d_mcg + it.vit_d_mcg * m,
      };
    },
    {
      calories: 0,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 0,
      fiber_g: 0,
      iron_mg: 0,
      calcium_mg: 0,
      vit_d_mcg: 0,
    }
  );
  if (!deltas) return base;
  return {
    ...base,
    calories: Math.max(0, base.calories + deltas.calorie_delta),
    protein_g: Math.max(0, base.protein_g + deltas.protein_delta_g),
    carbs_g: Math.max(0, base.carbs_g + deltas.carbs_delta_g),
    fat_g: Math.max(0, base.fat_g + deltas.fat_delta_g),
  };
}

function recomputeDayTotals(day: WeeklyMealDay): WeeklyMealDay {
  return {
    ...day,
    meal_count: day.meals.length,
    total_calories: round1(day.meals.reduce((s, m) => s + m.total_calories, 0)),
    total_protein_g: round1(day.meals.reduce((s, m) => s + m.total_protein_g, 0)),
    total_carbs_g: round1(day.meals.reduce((s, m) => s + m.total_carbs_g, 0)),
    total_fat_g: round1(day.meals.reduce((s, m) => s + m.total_fat_g, 0)),
    total_fiber_g: round1(day.meals.reduce((s, m) => s + m.total_fiber_g, 0)),
    total_iron_mg: round2(day.meals.reduce((s, m) => s + m.total_iron_mg, 0)),
  };
}

function applyOptimisticCommitMeal(
  payload: CommitMealPayload,
  mealId: string,
  loggedAt: string
): void {
  const totals = computeMealTotals(payload.items, payload.clarifier_deltas);
  const today = toPktDateStr(loggedAt);

  // 1. Update recent meals cache
  const recent = getCachedRecentMeals(payload.user_id) ?? [];
  const newRecent: RecentMeal = {
    id: mealId,
    meal_type: payload.meal_type,
    logged_at: loggedAt,
    raw_input: payload.raw_input ?? null,
    image_url: payload.image_url ?? null,
    total_calories: round1(totals.calories),
    total_protein_g: round1(totals.protein_g),
    total_carbs_g: round1(totals.carbs_g),
    total_fat_g: round1(totals.fat_g),
    total_fiber_g: round1(totals.fiber_g),
    total_iron_mg: round2(totals.iron_mg),
    total_calcium_mg: round1(totals.calcium_mg),
    total_vit_d_mcg: round2(totals.vit_d_mcg),
  };
  setCachedRecentMeals(payload.user_id, [newRecent, ...recent].slice(0, 20));

  // 2. Update weekly meal log cache
  const weekly = getCachedWeeklyMealLog(payload.user_id);
  const newLoggedMeal: LoggedMealRecord = {
    id: mealId,
    meal_type: payload.meal_type,
    input_mode: payload.input_mode,
    logged_at: loggedAt,
    raw_input: payload.raw_input ?? null,
    image_url: payload.image_url ?? null,
    total_calories: round1(totals.calories),
    total_protein_g: round1(totals.protein_g),
    total_carbs_g: round1(totals.carbs_g),
    total_fat_g: round1(totals.fat_g),
    total_fiber_g: round1(totals.fiber_g),
    total_iron_mg: round2(totals.iron_mg),
    total_calcium_mg: round1(totals.calcium_mg),
    total_vit_d_mcg: round2(totals.vit_d_mcg),
    meal_items: payload.items.map((it) => ({
      item_name: it.item_name,
      portion_label: it.portion_label,
      multiplier: it.multiplier,
      calories: round1(it.calories * it.multiplier),
      protein_g: round1(it.protein_g * it.multiplier),
      carbs_g: round1(it.carbs_g * it.multiplier),
      fat_g: round1(it.fat_g * it.multiplier),
      fiber_g: round1(it.fiber_g * it.multiplier),
      iron_mg: round2(it.iron_mg * it.multiplier),
      calcium_mg: round1(it.calcium_mg * it.multiplier),
      vit_d_mcg: round2(it.vit_d_mcg * it.multiplier),
    })),
  };

  if (weekly) {
    const existingDayIdx = weekly.days.findIndex((d) => d.date === today);
    let updatedDays: WeeklyMealDay[];
    if (existingDayIdx !== -1) {
      updatedDays = weekly.days.map((day, idx) =>
        idx === existingDayIdx
          ? recomputeDayTotals({ ...day, meals: [newLoggedMeal, ...day.meals] })
          : day
      );
    } else {
      updatedDays = [
        ...weekly.days,
        recomputeDayTotals({
          date: today,
          meal_count: 1,
          total_calories: 0,
          total_protein_g: 0,
          total_carbs_g: 0,
          total_fat_g: 0,
          total_fiber_g: 0,
          total_iron_mg: 0,
          meals: [newLoggedMeal],
        }),
      ];
    }
    setCachedWeeklyMealLog(payload.user_id, { days: updatedDays });
  } else {
    setCachedWeeklyMealLog(payload.user_id, {
      days: [
        recomputeDayTotals({
          date: today,
          meal_count: 1,
          total_calories: 0,
          total_protein_g: 0,
          total_carbs_g: 0,
          total_fat_g: 0,
          total_fiber_g: 0,
          total_iron_mg: 0,
          meals: [newLoggedMeal],
        }),
      ],
    });
  }

  // 3. Update heatmap cache
  const heatmap = getCachedHeatmap(payload.user_id);
  if (heatmap) {
    const idx = heatmap.days.findIndex((d) => d.date === today);
    const updatedDays: DailyNutrientRow[] =
      idx !== -1
        ? heatmap.days.map((d, i) =>
            i === idx
              ? {
                  ...d,
                  calories: round1(d.calories + totals.calories),
                  protein_g: round1(d.protein_g + totals.protein_g),
                  carbs_g: round1(d.carbs_g + totals.carbs_g),
                  fat_g: round1(d.fat_g + totals.fat_g),
                  fiber_g: round1(d.fiber_g + totals.fiber_g),
                  iron_mg: round2(d.iron_mg + totals.iron_mg),
                  calcium_mg: round1(d.calcium_mg + totals.calcium_mg),
                  vit_d_mcg: round2(d.vit_d_mcg + totals.vit_d_mcg),
                  meal_count: d.meal_count + 1,
                }
              : d
          )
        : [
            ...heatmap.days,
            {
              date: today,
              calories: round1(totals.calories),
              protein_g: round1(totals.protein_g),
              carbs_g: round1(totals.carbs_g),
              fat_g: round1(totals.fat_g),
              fiber_g: round1(totals.fiber_g),
              iron_mg: round2(totals.iron_mg),
              calcium_mg: round1(totals.calcium_mg),
              vit_d_mcg: round2(totals.vit_d_mcg),
              meal_count: 1,
            },
          ];
    setCachedHeatmap(payload.user_id, { ...heatmap, days: updatedDays });
  }
}

function applyOptimisticDeleteMeal(userId: string, mealId: string): void {
  // Find the meal before deleting so we know its date & nutrients for heatmap adjustment
  const weekly = getCachedWeeklyMealLog(userId);
  let deletedMeal: LoggedMealRecord | undefined;
  let deletedDate = todayIsoDate();

  if (weekly) {
    const updatedDays = weekly.days.map((day) => {
      const found = day.meals.find((m) => m.id === mealId);
      if (!found) return day;
      deletedMeal = found;
      deletedDate = day.date;
      return recomputeDayTotals({
        ...day,
        meals: day.meals.filter((m) => m.id !== mealId),
      });
    });
    setCachedWeeklyMealLog(userId, { days: updatedDays });
  }

  const recent = getCachedRecentMeals(userId);
  let deletedRecent: RecentMeal | undefined;
  if (recent) {
    deletedRecent = recent.find((m) => m.id === mealId);
    setCachedRecentMeals(
      userId,
      recent.filter((m) => m.id !== mealId)
    );
  }

  const mealToSubtract = deletedMeal ?? deletedRecent;
  if (mealToSubtract) {
    const heatmap = getCachedHeatmap(userId);
    if (heatmap) {
      const targetDate = deletedMeal ? deletedDate : toPktDateStr(mealToSubtract.logged_at);
      const updatedDays = heatmap.days.map((d) => {
        if (d.date !== targetDate) return d;
        return {
          ...d,
          calories: Math.max(0, round1(d.calories - mealToSubtract.total_calories)),
          protein_g: Math.max(0, round1(d.protein_g - mealToSubtract.total_protein_g)),
          carbs_g: Math.max(0, round1(d.carbs_g - mealToSubtract.total_carbs_g)),
          fat_g: Math.max(0, round1(d.fat_g - mealToSubtract.total_fat_g)),
          fiber_g: Math.max(0, round1(d.fiber_g - mealToSubtract.total_fiber_g)),
          iron_mg: Math.max(0, round2(d.iron_mg - mealToSubtract.total_iron_mg)),
          calcium_mg: Math.max(0, round1(d.calcium_mg - mealToSubtract.total_calcium_mg)),
          vit_d_mcg: Math.max(0, round2(d.vit_d_mcg - mealToSubtract.total_vit_d_mcg)),
          meal_count: Math.max(0, d.meal_count - 1),
        };
      });
      setCachedHeatmap(userId, { ...heatmap, days: updatedDays });
    }
  }
}

function applyOptimisticSaveProfile(profile: UserProfile): void {
  setCachedProfile(profile.id, profile);
  const heatmap = getCachedHeatmap(profile.id);
  if (heatmap) {
    setCachedHeatmap(profile.id, {
      ...heatmap,
      targets: {
        calories: profile.daily_calorie_target,
        protein_g: profile.daily_protein_g,
        carbs_g: profile.daily_carbs_g,
        fat_g: profile.daily_fat_g,
        fiber_g: profile.daily_fiber_g,
        iron_mg: profile.daily_iron_mg,
        calcium_mg: profile.daily_calcium_mg,
        vit_d_mcg: profile.daily_vit_d_mcg,
      },
    });
  }
}
