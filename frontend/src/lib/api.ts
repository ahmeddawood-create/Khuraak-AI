import type {
  ExplainGapResponse,
  FixDayResponse,
  HeatmapResponse,
  InputMode,
  MealAnalyzeResponse,
  MealItemEstimate,
  MealType,
  PlannedMealSlot,
  RecentMeal,
  UserProfile,
  WeeklyMealLogResponse,
  WeeklyPlanResponse,
} from "./types";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";
export const DEMO_USER_ID =
  import.meta.env.VITE_DEMO_USER_ID || "00000000-0000-0000-0000-000000000001";

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || "Request failed");
  }
  return res.json() as Promise<T>;
}

export async function analyzeMeal(params: {
  text?: string;
  image?: File | null;
  audio?: Blob | null;
}): Promise<MealAnalyzeResponse> {
  const form = new FormData();
  if (params.text) form.append("text_input", params.text);
  if (params.image) form.append("image", params.image);
  if (params.audio) form.append("audio", params.audio, "voice-note.webm");
  const res = await fetch(`${API_BASE}/api/meals/analyze`, { method: "POST", body: form });
  return handleJson<MealAnalyzeResponse>(res);
}

export async function uploadMealImage(userId: string, image: File): Promise<string> {
  const form = new FormData();
  form.append("user_id", userId);
  form.append("image", image);
  const res = await fetch(`${API_BASE}/api/meals/upload-image`, { method: "POST", body: form });
  const data = await handleJson<{ image_url: string }>(res);
  return data.image_url;
}

export async function commitMeal(payload: {
  user_id: string;
  meal_type: MealType;
  input_mode: InputMode;
  raw_input?: string;
  image_url?: string;
  clarifier_answers: Record<string, string>;
  items: MealItemEstimate[];
}): Promise<{ meal_id: string }> {
  const res = await fetch(`${API_BASE}/api/meals/commit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<{ meal_id: string }>(res);
}

export async function fetchRecentMeals(userId: string, limit = 8): Promise<RecentMeal[]> {
  const res = await fetch(
    `${API_BASE}/api/meals/recent?user_id=${encodeURIComponent(userId)}&limit=${limit}`
  );
  const data = await handleJson<{ meals: RecentMeal[] }>(res);
  return data.meals;
}

export async function fetchWeeklyMealLog(userId: string, days = 7): Promise<WeeklyMealLogResponse> {
  const res = await fetch(
    `${API_BASE}/api/meals/week?user_id=${encodeURIComponent(userId)}&days=${days}`
  );
  return handleJson<WeeklyMealLogResponse>(res);
}

export async function deleteMeal(
  userId: string,
  mealId: string
): Promise<{ deleted: boolean; meal_id: string }> {
  const res = await fetch(
    `${API_BASE}/api/meals/${encodeURIComponent(mealId)}?user_id=${encodeURIComponent(userId)}`,
    { method: "DELETE" }
  );
  return handleJson<{ deleted: boolean; meal_id: string }>(res);
}

export async function fetchHeatmap(userId: string): Promise<HeatmapResponse> {
  const res = await fetch(`${API_BASE}/api/analytics/heatmap?user_id=${encodeURIComponent(userId)}&days=7`);
  return handleJson<HeatmapResponse>(res);
}

export async function runFixMyDay(userId: string): Promise<FixDayResponse> {
  const res = await fetch(`${API_BASE}/api/analytics/fix-day`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user_id: userId }),
  });
  return handleJson<FixDayResponse>(res);
}

export async function explainNutrientGap(
  userId: string,
  nutrient: string,
  date?: string
): Promise<ExplainGapResponse> {
  const res = await fetch(`${API_BASE}/api/analytics/explain-gap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user_id: userId, nutrient, date }),
  });
  return handleJson<ExplainGapResponse>(res);
}

export async function fetchLatestPlan(userId: string): Promise<{ plan: WeeklyPlanResponse | null }> {
  const res = await fetch(`${API_BASE}/api/planner/latest?user_id=${encodeURIComponent(userId)}`);
  return handleJson<{ plan: WeeklyPlanResponse | null }>(res);
}

export async function generateWeeklyPlan(payload: {
  user_id: string;
  budget_pkr: number;
  cooking_days_per_week: number;
  goal: string;
  dislikes: string[];
}): Promise<WeeklyPlanResponse> {
  const res = await fetch(`${API_BASE}/api/planner/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<WeeklyPlanResponse>(res);
}

export async function swapPlannedMeal(
  userId: string,
  plannedMealId: string,
  reason?: string
): Promise<PlannedMealSlot> {
  const res = await fetch(`${API_BASE}/api/planner/swap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user_id: userId, planned_meal_id: plannedMealId, reason }),
  });
  return handleJson<PlannedMealSlot>(res);
}

export async function seedDemoWeek(userId: string): Promise<{ meals_inserted: number }> {
  const res = await fetch(`${API_BASE}/api/demo/seed?user_id=${encodeURIComponent(userId)}`, {
    method: "POST",
  });
  return handleJson<{ meals_inserted: number }>(res);
}

export async function fetchProfile(userId: string): Promise<UserProfile> {
  const res = await fetch(`${API_BASE}/api/profile?user_id=${encodeURIComponent(userId)}`);
  const data = await handleJson<{ profile: UserProfile }>(res);
  return data.profile;
}

export async function saveProfile(profile: UserProfile): Promise<UserProfile> {
  const res = await fetch(`${API_BASE}/api/profile`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      user_id: profile.id,
      display_name: profile.display_name,
      daily_calorie_target: profile.daily_calorie_target,
      daily_protein_g: profile.daily_protein_g,
      daily_carbs_g: profile.daily_carbs_g,
      daily_fat_g: profile.daily_fat_g,
      daily_fiber_g: profile.daily_fiber_g,
      daily_iron_mg: profile.daily_iron_mg,
      daily_calcium_mg: profile.daily_calcium_mg,
      daily_vit_d_mcg: profile.daily_vit_d_mcg,
      dietary_constraints: profile.dietary_constraints,
    }),
  });
  const data = await handleJson<{ profile: UserProfile }>(res);
  return data.profile;
}
