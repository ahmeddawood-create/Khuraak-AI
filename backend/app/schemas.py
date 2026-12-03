from datetime import date, datetime
from typing import Literal, Optional
from pydantic import BaseModel, Field


MealType = Literal["breakfast", "lunch", "dinner", "snack"]
InputMode = Literal["photo", "text", "voice", "quick_relog"]


class MealItemEstimate(BaseModel):
    item_name: str = Field(..., description="Pakistani or general food item name, e.g. 'Daal Masoor' or 'Whole Wheat Roti'")
    portion_label: str = Field(..., description="Human-readable portion, e.g. '1 cup (240g)' or '1 medium'")
    multiplier: float = Field(..., description="Default to 1.0", ge=0.1, le=5.0)
    calories: float = Field(..., ge=0)
    protein_g: float = Field(..., ge=0)
    carbs_g: float = Field(..., ge=0)
    fat_g: float = Field(..., ge=0)
    fiber_g: float = Field(..., ge=0)
    iron_mg: float = Field(..., ge=0)
    calcium_mg: float = Field(..., ge=0)
    vit_d_mcg: float = Field(..., ge=0)
    confidence: float = Field(..., ge=0.0, le=1.0)


class ClarifierOption(BaseModel):
    label: str
    calorie_delta: float
    fat_delta_g: float
    carbs_delta_g: float
    protein_delta_g: float


class ClarifierQuestion(BaseModel):
    id: str
    question: str
    options: list[ClarifierOption]


class MealAnalyzeResponse(BaseModel):
    detected_summary: str
    items: list[MealItemEstimate]
    clarifier_questions: list[ClarifierQuestion]
    notes: str


class ClarifierDelta(BaseModel):
    calorie_delta: float = 0
    fat_delta_g: float = 0
    carbs_delta_g: float = 0
    protein_delta_g: float = 0


class MealCommitRequest(BaseModel):
    user_id: Optional[str] = None
    meal_type: MealType
    input_mode: InputMode
    raw_input: Optional[str] = None
    image_url: Optional[str] = None
    clarifier_answers: dict[str, str] = Field(default_factory=dict)
    clarifier_deltas: Optional[ClarifierDelta] = None
    items: list[MealItemEstimate]
    logged_at: Optional[datetime] = None


class NutrientTargets(BaseModel):
    calories: float = 2000
    protein_g: float = 90
    carbs_g: float = 230
    fat_g: float = 65
    fiber_g: float = 28
    iron_mg: float = 14
    calcium_mg: float = 1000
    vit_d_mcg: float = 15


class DailyNutrientRow(BaseModel):
    date: str
    calories: float = 0
    protein_g: float = 0
    carbs_g: float = 0
    fat_g: float = 0
    fiber_g: float = 0
    iron_mg: float = 0
    calcium_mg: float = 0
    vit_d_mcg: float = 0
    meal_count: int = 0


class HeatmapResponse(BaseModel):
    days: list[DailyNutrientRow]
    targets: NutrientTargets
    low_nutrients: list[str]


class FixDayRequest(BaseModel):
    user_id: Optional[str] = None


class FixDaySuggestion(BaseModel):
    title: str
    description: str
    meal_type: MealType
    adds_protein_g: float
    adds_calories: float
    adds_iron_mg: float
    adds_fiber_g: float
    adds_calcium_mg: float
    adds_vit_d_mcg: float
    source_type: Literal["past_meal", "local_addon"]


class FixDayResponse(BaseModel):
    summary: str
    remaining_calories: float
    remaining_protein_g: float
    suggestions: list[FixDaySuggestion]


class ExplainGapRequest(BaseModel):
    user_id: Optional[str] = None
    nutrient: str
    date: Optional[str] = None


class ExplainGapResponse(BaseModel):
    nutrient: str
    diagnosis: str
    recommended_past_meals: list[str]
    local_budget_fixes: list[str]


class PlannerGenerateRequest(BaseModel):
    user_id: Optional[str] = None
    week_start: Optional[date] = None
    budget_pkr: int = Field(default=6000, ge=1000, le=100000)
    cooking_days_per_week: int = Field(default=4, ge=1, le=7)
    goal: str = "Balanced energy & higher protein"
    dislikes: list[str] = Field(default_factory=list)


class GeneratedMealSlot(BaseModel):
    day_index: int = Field(..., ge=0, le=6)
    meal_type: MealType
    dish_name: str
    is_leftover: bool
    reason: str
    est_calories: float
    est_protein_g: float
    est_iron_mg: float


class PlannedMealSlot(GeneratedMealSlot):
    id: Optional[str] = None


class GroceryItem(BaseModel):
    category: Literal["Sabzi & Fruit", "Kiryana & Daal", "Dairy, Eggs & Meat", "Bakery & Staples"]
    item: str
    qty: str
    est_pkr: int
    checked: bool


class WeeklyPlanResponse(BaseModel):
    plan_id: str
    week_start: str
    budget_pkr: int
    cooking_days_per_week: int
    meals: list[PlannedMealSlot]
    grocery_list: list[GroceryItem]


class SwapMealRequest(BaseModel):
    user_id: Optional[str] = None
    planned_meal_id: str
    reason: Optional[str] = None


class SwapMealResponse(BaseModel):
    slot: PlannedMealSlot
    grocery_list: list[GroceryItem]


class GroceryListUpdateRequest(BaseModel):
    grocery_list: list[GroceryItem]


class MealItemRecord(BaseModel):
    id: Optional[str] = None
    item_name: str
    portion_label: Optional[str] = None
    multiplier: float = 1.0
    calories: float = 0
    protein_g: float = 0
    carbs_g: float = 0
    fat_g: float = 0
    fiber_g: float = 0
    iron_mg: float = 0
    calcium_mg: float = 0
    vit_d_mcg: float = 0


class LoggedMealRecord(BaseModel):
    id: str
    meal_type: MealType
    input_mode: Optional[str] = None
    logged_at: str
    raw_input: Optional[str] = None
    image_url: Optional[str] = None
    total_calories: float = 0
    total_protein_g: float = 0
    total_carbs_g: float = 0
    total_fat_g: float = 0
    total_fiber_g: float = 0
    total_iron_mg: float = 0
    total_calcium_mg: float = 0
    total_vit_d_mcg: float = 0
    meal_items: list[MealItemRecord] = Field(default_factory=list)


class WeeklyMealDay(BaseModel):
    date: str
    meal_count: int = 0
    total_calories: float = 0
    total_protein_g: float = 0
    total_carbs_g: float = 0
    total_fat_g: float = 0
    total_fiber_g: float = 0
    total_iron_mg: float = 0
    meals: list[LoggedMealRecord] = Field(default_factory=list)


class WeeklyMealLogResponse(BaseModel):
    days: list[WeeklyMealDay]
