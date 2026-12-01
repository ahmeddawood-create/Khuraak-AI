from pydantic import BaseModel
from google.genai import types
from app.agents import get_genai_client
from app.config import get_settings
from app.schemas import GeneratedMealSlot, GroceryItem

PLANNER_SYSTEM_PROMPT = """
You are a Pakistani household meal-planning AI ("Ghar Ka Khana" mode).
Design realistic 7-day Pakistani meal plans that respect:
1. Batch cooking & leftovers: Households do NOT cook 21 distinct meals a week. If the user cooks N days/week, schedule a fresh handi/salan on cooking days and mark the next day's lunch or dinner as `is_leftover: true` reusing that dish.
2. Reuse the user's favorite past meals where possible, while fixing their weekly nutrient gaps (Protein, Iron, Fiber, Calcium).
3. Stay within their weekly PKR grocery budget and respect all dislikes/dietary constraints.
4. Generate a categorized PKR grocery list ("Sabzi & Fruit", "Kiryana & Daal", "Dairy, Eggs & Meat", "Bakery & Staples") with realistic Pakistani quantities and PKR cost estimates (set `checked` to false).
"""


class GeneratedPlanPayload(BaseModel):
    meals: list[GeneratedMealSlot]
    grocery_list: list[GroceryItem]


def generate_weekly_plan(
    profile: dict,
    past_meals: list[dict],
    budget_pkr: int,
    cooking_days_per_week: int,
    goal: str,
    dislikes: list[str],
) -> GeneratedPlanPayload:
    client = get_genai_client()
    settings = get_settings()

    past_summary = [
        f"{m.get('meal_type')}: {m.get('raw_input') or 'Logged meal'} ({m.get('total_calories', 0)} kcal, {m.get('total_protein_g', 0)}g protein)"
        for m in past_meals[:25]
    ]

    prompt = f"""
Create a 7-day meal plan (day_index 0 to 6, covering breakfast, lunch, dinner each day = 21 slots).
User Targets: {profile.get('daily_calorie_target', 2000)} kcal/day, {profile.get('daily_protein_g', 90)}g protein/day, {profile.get('daily_iron_mg', 14)}mg iron/day.
Long-term constraints: {profile.get('dietary_constraints', [])}
Goal: {goal}
Weekly Grocery Budget: PKR {budget_pkr}
Cooking days per week: {cooking_days_per_week} (use leftovers on non-cooking days!)
Dislikes / Avoid: {dislikes}
User's recent meal history for familiarity:
{chr(10).join(past_summary) if past_summary else 'No history yet; use classic balanced Pakistani home meals.'}
"""

    response = client.models.generate_content(
        model=settings.gemini_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=PLANNER_SYSTEM_PROMPT,
            response_mime_type="application/json",
            response_schema=GeneratedPlanPayload,
            temperature=0.4,
        ),
    )
    return GeneratedPlanPayload.model_validate_json(response.text)


def smart_swap_meal(
    current_meal: dict,
    profile: dict,
    past_meals: list[dict],
    reason: str | None = None,
) -> GeneratedMealSlot:
    client = get_genai_client()
    settings = get_settings()

    past_dishes = list({m.get("raw_input") for m in past_meals if m.get("raw_input")})[:15]
    prompt = f"""
Replace this single planned meal with a macro-equivalent Pakistani dish:
- Current dish: {current_meal.get('dish_name')} ({current_meal.get('meal_type')}, day {current_meal.get('day_index')})
- Target calories: ~{current_meal.get('est_calories', 500)} kcal, protein: ~{current_meal.get('est_protein_g', 22)}g
- User reason for swap: {reason or 'Wants variety'}
- User constraints: {profile.get('dietary_constraints', [])}
- Past dishes they like: {past_dishes}
Keep day_index={current_meal.get('day_index')} and meal_type="{current_meal.get('meal_type')}".
"""
    response = client.models.generate_content(
        model=settings.gemini_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=PLANNER_SYSTEM_PROMPT,
            response_mime_type="application/json",
            response_schema=GeneratedMealSlot,
            temperature=0.5,
        ),
    )
    return GeneratedMealSlot.model_validate_json(response.text)
