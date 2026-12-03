export type MealType = "breakfast" | "lunch" | "dinner" | "snack";
export type InputMode = "photo" | "text" | "voice" | "quick_relog";

export interface AuthUser {
  id: string;
  email: string;
  display_name: string;
}

export interface AuthSession {
  access_token: string;
  refresh_token?: string | null;
  user: AuthUser;
}

export interface AuthResponse {
  access_token?: string | null;
  refresh_token?: string | null;
  user?: AuthUser | null;
  requires_email_confirmation: boolean;
  message?: string | null;
}

export interface MealItemEstimate {
  item_name: string;
  portion_label: string;
  multiplier: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  iron_mg: number;
  calcium_mg: number;
  vit_d_mcg: number;
  confidence: number;
}

export interface ClarifierDelta {
  calorie_delta: number;
  fat_delta_g: number;
  carbs_delta_g: number;
  protein_delta_g: number;
}

export interface ClarifierOption {
  label: string;
  calorie_delta: number;
  fat_delta_g: number;
  carbs_delta_g: number;
  protein_delta_g: number;
}

export interface ClarifierQuestion {
  id: string;
  question: string;
  options: ClarifierOption[];
}

export interface MealAnalyzeResponse {
  detected_summary: string;
  items: MealItemEstimate[];
  clarifier_questions: ClarifierQuestion[];
  notes: string;
}

export interface DailyNutrientRow {
  date: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  iron_mg: number;
  calcium_mg: number;
  vit_d_mcg: number;
  meal_count: number;
}

export interface NutrientTargets {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  iron_mg: number;
  calcium_mg: number;
  vit_d_mcg: number;
}

export interface HeatmapResponse {
  days: DailyNutrientRow[];
  targets: NutrientTargets;
  low_nutrients: string[];
}

export interface FixDaySuggestion {
  title: string;
  description: string;
  meal_type: MealType;
  adds_protein_g: number;
  adds_calories: number;
  adds_iron_mg: number;
  adds_fiber_g: number;
  adds_calcium_mg: number;
  adds_vit_d_mcg: number;
  source_type: "past_meal" | "local_addon";
}

export interface FixDayResponse {
  summary: string;
  remaining_calories: number;
  remaining_protein_g: number;
  suggestions: FixDaySuggestion[];
}

export interface ExplainGapResponse {
  nutrient: string;
  diagnosis: string;
  recommended_past_meals: string[];
  local_budget_fixes: string[];
}

export interface PlannedMealSlot {
  id?: string;
  day_index: number;
  meal_type: MealType;
  dish_name: string;
  is_leftover: boolean;
  reason: string;
  est_calories: number;
  est_protein_g: number;
  est_iron_mg: number;
}

export interface GroceryItem {
  category: "Sabzi & Fruit" | "Kiryana & Daal" | "Dairy, Eggs & Meat" | "Bakery & Staples";
  item: string;
  qty: string;
  est_pkr: number;
  checked: boolean;
}

export interface WeeklyPlanResponse {
  plan_id: string;
  week_start: string;
  budget_pkr: number;
  cooking_days_per_week: number;
  meals: PlannedMealSlot[];
  grocery_list: GroceryItem[];
}

export interface SwapMealResponse {
  slot: PlannedMealSlot;
  grocery_list: GroceryItem[];
}

export interface RecentMeal {
  id: string;
  meal_type: MealType;
  logged_at: string;
  raw_input: string | null;
  image_url: string | null;
  total_calories: number;
  total_protein_g: number;
  total_carbs_g: number;
  total_fat_g: number;
  total_fiber_g: number;
  total_iron_mg: number;
  total_calcium_mg: number;
  total_vit_d_mcg: number;
}

export interface UserProfile {
  id: string;
  display_name: string;
  daily_calorie_target: number;
  daily_protein_g: number;
  daily_carbs_g: number;
  daily_fat_g: number;
  daily_fiber_g: number;
  daily_iron_mg: number;
  daily_calcium_mg: number;
  daily_vit_d_mcg: number;
  dietary_constraints: string[];
}

export interface MealItemRecord {
  id?: string;
  item_name: string;
  portion_label?: string | null;
  multiplier: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  iron_mg: number;
  calcium_mg: number;
  vit_d_mcg: number;
}

export interface LoggedMealRecord {
  id: string;
  meal_type: MealType;
  input_mode?: string | null;
  logged_at: string;
  raw_input: string | null;
  image_url: string | null;
  total_calories: number;
  total_protein_g: number;
  total_carbs_g: number;
  total_fat_g: number;
  total_fiber_g: number;
  total_iron_mg: number;
  total_calcium_mg: number;
  total_vit_d_mcg: number;
  meal_items: MealItemRecord[];
}

export interface WeeklyMealDay {
  date: string;
  meal_count: number;
  total_calories: number;
  total_protein_g: number;
  total_carbs_g: number;
  total_fat_g: number;
  total_fiber_g: number;
  total_iron_mg: number;
  meals: LoggedMealRecord[];
}

export interface WeeklyMealLogResponse {
  days: WeeklyMealDay[];
}
