import {
  enqueueCommitMeal,
  enqueueDeleteMeal,
  enqueueSaveProfile,
  getCachedHeatmap,
  getCachedLatestPlan,
  getCachedProfile,
  getCachedRecentMeals,
  getCachedWeeklyMealLog,
  getSyncQueue,
  setCachedHeatmap,
  setCachedLatestPlan,
  setCachedProfile,
  setCachedRecentMeals,
  setCachedWeeklyMealLog,
  setSyncQueue,
  type CommitMealPayload,
  type PendingSyncOperation,
} from "./offlineStorage";
import type {
  AuthResponse,
  AuthSession,
  AuthUser,
  ExplainGapResponse,
  FixDayResponse,
  GroceryItem,
  HeatmapResponse,
  MealAnalyzeResponse,
  RecentMeal,
  SwapMealResponse,
  UserProfile,
  WeeklyMealLogResponse,
  WeeklyPlanResponse,
} from "./types";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";
const AUTH_SESSION_KEY = "khuraak_auth_session_v1";

let unauthorizedHandler: (() => void) | null = null;

export function setOnUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function getStoredSession(): AuthSession | null {
  try {
    const raw = window.localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.access_token || !parsed?.user?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setStoredSession(session: AuthSession | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(AUTH_SESSION_KEY);
    } else {
      window.localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage errors
  }
}

class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

export function isBrowserOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine;
}

function isNetworkError(err: unknown): boolean {
  if (!isBrowserOnline()) return true;
  if (err instanceof HttpError) return false;
  return err instanceof TypeError;
}

export function formatErrorDetail(detail: unknown, fallback = "Request failed"): string {
  if (typeof detail === "string") {
    return detail.trim() || fallback;
  }
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => {
        if (typeof item === "string") return item.trim();
        if (item && typeof item === "object") {
          const obj = item as { loc?: unknown; msg?: unknown; message?: unknown };
          const rawMsg =
            typeof obj.msg === "string"
              ? obj.msg
              : typeof obj.message === "string"
                ? obj.message
                : "";
          const cleanedMsg = rawMsg.replace(/^Value error,\s*/i, "").trim();
          const locParts = Array.isArray(obj.loc)
            ? obj.loc
                .filter((seg, idx) => !(idx === 0 && (seg === "body" || seg === "query" || seg === "path")))
                .map(String)
            : [];
          const field = locParts.join(".");
          if (field && cleanedMsg) return `${field}: ${cleanedMsg}`;
          if (cleanedMsg) return cleanedMsg;
          try {
            return JSON.stringify(item);
          } catch {
            return "";
          }
        }
        return item == null ? "" : String(item);
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join("; ") : fallback;
  }
  if (detail && typeof detail === "object") {
    const obj = detail as { message?: unknown; msg?: unknown };
    if (typeof obj.message === "string" && obj.message.trim()) return obj.message.trim();
    if (typeof obj.msg === "string" && obj.msg.trim()) return obj.msg.trim();
    try {
      return JSON.stringify(detail);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const fallback = res.statusText || "Request failed";
    const err = await res.json().catch(() => ({ detail: fallback }));
    const detail =
      err && typeof err === "object" && "detail" in err
        ? (err as { detail: unknown }).detail
        : undefined;
    throw new HttpError(formatErrorDetail(detail, fallback), res.status);
  }
  return res.json() as Promise<T>;
}

let activeRefreshPromise: Promise<AuthSession | null> | null = null;

async function tryRefreshSession(): Promise<AuthSession | null> {
  if (activeRefreshPromise) return activeRefreshPromise;
  const current = getStoredSession();
  if (!current?.refresh_token) return null;

  activeRefreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: current.refresh_token }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as AuthResponse;
      if (!data.access_token || !data.user) return null;
      const next: AuthSession = {
        access_token: data.access_token,
        refresh_token: data.refresh_token ?? current.refresh_token,
        user: data.user,
      };
      setStoredSession(next);
      return next;
    } catch {
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const session = getStoredSession();
  const headers = new Headers(init.headers);
  if (session?.access_token) {
    headers.set("Authorization", `Bearer ${session.access_token}`);
  }

  let res = await fetch(input, { ...init, headers });
  if (res.status === 401 && session?.refresh_token) {
    const refreshed = await tryRefreshSession();
    if (refreshed?.access_token) {
      headers.set("Authorization", `Bearer ${refreshed.access_token}`);
      res = await fetch(input, { ...init, headers });
    }
  }

  if (res.status === 401) {
    setStoredSession(null);
    unauthorizedHandler?.();
  }
  return res;
}

// --- Auth API ---
export async function registerUser(params: {
  email: string;
  password: string;
  display_name: string;
}): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await handleJson<AuthResponse>(res);
  if (data.access_token && data.user) {
    setStoredSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      user: data.user,
    });
  }
  return data;
}

export async function loginUser(params: {
  email: string;
  password: string;
}): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await handleJson<AuthResponse>(res);
  if (data.access_token && data.user) {
    setStoredSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      user: data.user,
    });
  }
  return data;
}

export async function demoLogin(): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE}/api/auth/demo`, {
    method: "POST",
  });
  const data = await handleJson<AuthResponse>(res);
  if (data.access_token && data.user) {
    setStoredSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      user: data.user,
    });
  }
  return data;
}

export async function fetchCurrentUser(): Promise<AuthUser> {
  const res = await authFetch(`${API_BASE}/api/auth/me`);
  const data = await handleJson<{ user: AuthUser }>(res);
  return data.user;
}

export function logoutUser(): void {
  setStoredSession(null);
  void fetch(`${API_BASE}/api/auth/logout`, { method: "POST" }).catch(() => {});
}

// --- Raw network helpers (used both directly and during sync) ---
async function postCommitMeal(payload: CommitMealPayload): Promise<{ meal_id: string }> {
  const res = await authFetch(`${API_BASE}/api/meals/commit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<{ meal_id: string }>(res);
}

async function sendDeleteMeal(
  _userId: string,
  mealId: string
): Promise<{ deleted: boolean; meal_id: string }> {
  const res = await authFetch(`${API_BASE}/api/meals/${encodeURIComponent(mealId)}`, {
    method: "DELETE",
  });
  if (res.status === 404) {
    return { deleted: true, meal_id: mealId };
  }
  return handleJson<{ deleted: boolean; meal_id: string }>(res);
}

async function putSaveProfile(profile: UserProfile): Promise<UserProfile> {
  const res = await authFetch(`${API_BASE}/api/profile`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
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

// --- Sync Engine ---
export interface SyncResult {
  synced: number;
  remaining: number;
  failed: number;
}

let activeSyncPromise: Promise<SyncResult> | null = null;

export async function syncPendingOperations(userId?: string): Promise<SyncResult> {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    const activeUserId = userId ?? getStoredSession()?.user.id;
    if (!isBrowserOnline() || !activeUserId) {
      return { synced: 0, remaining: getSyncQueue().filter((op) => !activeUserId || op.userId === activeUserId).length, failed: 0 };
    }

    let synced = 0;
    let failed = 0;

    while (true) {
      const queue = getSyncQueue().filter((op) => op.userId === activeUserId);
      if (queue.length === 0) break;

      const op: PendingSyncOperation = queue[0];
      try {
        if (op.type === "commit_meal") {
          await postCommitMeal(op.payload);
        } else if (op.type === "delete_meal") {
          await sendDeleteMeal(op.userId, op.mealId);
        } else if (op.type === "save_profile") {
          const saved = await putSaveProfile(op.payload);
          setCachedProfile(saved.id, saved);
        }

        // Remove the completed head operation (re-read queue in case new items arrived)
        const latest = getSyncQueue();
        setSyncQueue(latest.filter((item) => item.id !== op.id));
        synced += 1;
      } catch (err) {
        if (isNetworkError(err)) {
          break;
        }
        // Drop permanent 4xx errors (except 401) so they don't block the queue; keep 5xx for retry
        if (err instanceof HttpError && err.status >= 400 && err.status < 500 && err.status !== 401) {
          const latest = getSyncQueue();
          setSyncQueue(latest.filter((item) => item.id !== op.id));
          failed += 1;
          continue;
        }
        break;
      }
    }

    return {
      synced,
      remaining: getSyncQueue().filter((op) => op.userId === activeUserId).length,
      failed,
    };
  })();

  try {
    return await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
  }
}

// --- Public API Functions ---
export async function analyzeMeal(params: {
  text?: string;
  image?: File | null;
  audio?: Blob | null;
}): Promise<MealAnalyzeResponse> {
  if (!isBrowserOnline()) {
    throw new Error("You are offline. Meal AI analysis requires an internet connection.");
  }
  const form = new FormData();
  if (params.text) form.append("text_input", params.text);
  if (params.image) form.append("image", params.image);
  if (params.audio) form.append("audio", params.audio, "voice-note.webm");
  const res = await authFetch(`${API_BASE}/api/meals/analyze`, { method: "POST", body: form });
  return handleJson<MealAnalyzeResponse>(res);
}

export async function uploadMealImage(_userId: string, image: File): Promise<string> {
  const form = new FormData();
  form.append("image", image);
  const res = await authFetch(`${API_BASE}/api/meals/upload-image`, { method: "POST", body: form });
  const data = await handleJson<{ image_url: string }>(res);
  return data.image_url;
}

export async function commitMeal(
  payload: CommitMealPayload
): Promise<{ meal_id: string; offline?: boolean }> {
  if (!isBrowserOnline()) {
    const tempId = enqueueCommitMeal(payload);
    return { meal_id: tempId, offline: true };
  }
  try {
    const res = await postCommitMeal(payload);
    return { ...res, offline: false };
  } catch (err) {
    if (isNetworkError(err)) {
      const tempId = enqueueCommitMeal(payload);
      return { meal_id: tempId, offline: true };
    }
    throw err;
  }
}

export async function fetchRecentMeals(userId: string, limit = 8): Promise<RecentMeal[]> {
  if (!isBrowserOnline()) {
    const cached = getCachedRecentMeals(userId);
    if (cached) return cached.slice(0, limit);
    throw new Error("Offline and no cached recent meals available.");
  }
  try {
    const res = await authFetch(
      `${API_BASE}/api/meals/recent?limit=${limit}`
    );
    const data = await handleJson<{ meals: RecentMeal[] }>(res);
    setCachedRecentMeals(userId, data.meals);
    return data.meals;
  } catch (err) {
    if (isNetworkError(err)) {
      const cached = getCachedRecentMeals(userId);
      if (cached) return cached.slice(0, limit);
    }
    throw err;
  }
}

export async function fetchWeeklyMealLog(
  userId: string,
  days = 7
): Promise<WeeklyMealLogResponse> {
  if (!isBrowserOnline()) {
    const cached = getCachedWeeklyMealLog(userId);
    if (cached) return cached;
    throw new Error("Offline and no cached weekly meal log available.");
  }
  try {
    const res = await authFetch(
      `${API_BASE}/api/meals/week?days=${days}`
    );
    const data = await handleJson<WeeklyMealLogResponse>(res);
    setCachedWeeklyMealLog(userId, data);
    return data;
  } catch (err) {
    if (isNetworkError(err)) {
      const cached = getCachedWeeklyMealLog(userId);
      if (cached) return cached;
    }
    throw err;
  }
}

export async function deleteMeal(
  userId: string,
  mealId: string
): Promise<{ deleted: boolean; meal_id: string; offline?: boolean }> {
  if (mealId.startsWith("offline-meal-") || !isBrowserOnline()) {
    enqueueDeleteMeal(userId, mealId);
    return { deleted: true, meal_id: mealId, offline: true };
  }
  try {
    const res = await sendDeleteMeal(userId, mealId);
    return { ...res, offline: false };
  } catch (err) {
    if (isNetworkError(err)) {
      enqueueDeleteMeal(userId, mealId);
      return { deleted: true, meal_id: mealId, offline: true };
    }
    throw err;
  }
}

export async function fetchHeatmap(userId: string): Promise<HeatmapResponse> {
  if (!isBrowserOnline()) {
    const cached = getCachedHeatmap(userId);
    if (cached) return cached;
    throw new Error("Offline and no cached nutrition heatmap available.");
  }
  try {
    const res = await authFetch(
      `${API_BASE}/api/analytics/heatmap?days=7`
    );
    const data = await handleJson<HeatmapResponse>(res);
    setCachedHeatmap(userId, data);
    return data;
  } catch (err) {
    if (isNetworkError(err)) {
      const cached = getCachedHeatmap(userId);
      if (cached) return cached;
    }
    throw err;
  }
}

export async function runFixMyDay(_userId: string): Promise<FixDayResponse> {
  if (!isBrowserOnline()) {
    throw new Error("You are offline. Fix-My-Day suggestions require an internet connection.");
  }
  const res = await authFetch(`${API_BASE}/api/analytics/fix-day`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  return handleJson<FixDayResponse>(res);
}

export async function explainNutrientGap(
  _userId: string,
  nutrient: string,
  date?: string
): Promise<ExplainGapResponse> {
  if (!isBrowserOnline()) {
    throw new Error("You are offline. Gap analysis requires an internet connection.");
  }
  const res = await authFetch(`${API_BASE}/api/analytics/explain-gap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nutrient, date }),
  });
  return handleJson<ExplainGapResponse>(res);
}

export async function fetchLatestPlan(
  userId: string
): Promise<{ plan: WeeklyPlanResponse | null }> {
  if (!isBrowserOnline()) {
    const cached = getCachedLatestPlan(userId);
    if (cached) return cached;
    throw new Error("Offline and no cached weekly plan available.");
  }
  try {
    const res = await authFetch(`${API_BASE}/api/planner/latest`);
    const data = await handleJson<{ plan: WeeklyPlanResponse | null }>(res);
    setCachedLatestPlan(userId, data);
    return data;
  } catch (err) {
    if (isNetworkError(err)) {
      const cached = getCachedLatestPlan(userId);
      if (cached) return cached;
    }
    throw err;
  }
}

export async function generateWeeklyPlan(payload: {
  user_id: string;
  budget_pkr: number;
  cooking_days_per_week: number;
  goal: string;
  dislikes: string[];
}): Promise<WeeklyPlanResponse> {
  if (!isBrowserOnline()) {
    throw new Error("You are offline. Generating a weekly plan requires an internet connection.");
  }
  const res = await authFetch(`${API_BASE}/api/planner/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      budget_pkr: payload.budget_pkr,
      cooking_days_per_week: payload.cooking_days_per_week,
      goal: payload.goal,
      dislikes: payload.dislikes,
    }),
  });
  const plan = await handleJson<WeeklyPlanResponse>(res);
  setCachedLatestPlan(payload.user_id, { plan });
  return plan;
}

export async function swapPlannedMeal(
  _userId: string,
  plannedMealId: string,
  reason?: string
): Promise<SwapMealResponse> {
  if (!isBrowserOnline()) {
    throw new Error("You are offline. Swapping planned meals requires an internet connection.");
  }
  const res = await authFetch(`${API_BASE}/api/planner/swap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ planned_meal_id: plannedMealId, reason }),
  });
  return handleJson<SwapMealResponse>(res);
}

export async function updateGroceryList(
  userId: string,
  planId: string,
  groceryList: GroceryItem[],
  updatedPlan?: WeeklyPlanResponse
): Promise<{ plan_id: string; grocery_list: GroceryItem[] }> {
  if (updatedPlan) {
    setCachedLatestPlan(userId, { plan: updatedPlan });
  }
  if (!isBrowserOnline()) {
    throw new Error("You are offline. Grocery checklist sync requires an internet connection.");
  }
  const res = await authFetch(`${API_BASE}/api/planner/${encodeURIComponent(planId)}/grocery`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grocery_list: groceryList }),
  });
  return handleJson<{ plan_id: string; grocery_list: GroceryItem[] }>(res);
}

export async function seedDemoWeek(_userId: string): Promise<{ meals_inserted: number }> {
  if (!isBrowserOnline()) {
    throw new Error("You are offline. Loading demo data requires an internet connection.");
  }
  const res = await authFetch(`${API_BASE}/api/demo/seed`, {
    method: "POST",
  });
  return handleJson<{ meals_inserted: number }>(res);
}

export async function fetchProfile(userId: string): Promise<UserProfile> {
  if (!isBrowserOnline()) {
    const cached = getCachedProfile(userId);
    if (cached) return cached;
    throw new Error("Offline and no cached profile available.");
  }
  try {
    const res = await authFetch(`${API_BASE}/api/profile`);
    const data = await handleJson<{ profile: UserProfile }>(res);
    setCachedProfile(userId, data.profile);
    return data.profile;
  } catch (err) {
    if (isNetworkError(err)) {
      const cached = getCachedProfile(userId);
      if (cached) return cached;
    }
    throw err;
  }
}

export async function saveProfile(
  profile: UserProfile
): Promise<UserProfile & { _offline?: boolean }> {
  if (!isBrowserOnline()) {
    enqueueSaveProfile(profile);
    return { ...profile, _offline: true };
  }
  try {
    const saved = await putSaveProfile(profile);
    setCachedProfile(saved.id, saved);
    return saved;
  } catch (err) {
    if (isNetworkError(err)) {
      enqueueSaveProfile(profile);
      return { ...profile, _offline: true };
    }
    throw err;
  }
}
