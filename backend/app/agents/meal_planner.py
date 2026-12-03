from pydantic import BaseModel
from google.genai import types
from app.agents import generate_content_with_retry, get_genai_client, validate_gemini_json
from app.config import get_settings
from app.schemas import GeneratedMealSlot, GroceryItem

PLANNER_SYSTEM_PROMPT = """
You are a Pakistani household meal-planning AI ("Ghar Ka Khana" mode).
Design realistic 7-day Pakistani meal plans that respect:
1. Batch cooking & leftovers: Households do NOT cook 21 distinct meals a week. If the user cooks N days/week, schedule fresh main dishes on cooking days and mark subsequent lunch or dinner slots as `is_leftover: true` reusing that dish.
2. Reuse the user's favorite past meals where possible, while specifically fixing their detected weekly nutrient gaps (e.g., Protein, Iron, Fiber, Calcium, Vitamin D).
3. Stay strictly within their weekly PKR grocery budget (sum of `est_pkr` across all grocery_list items MUST be <= budget_pkr) and respect all dislikes/dietary constraints.
4. Generate a categorized PKR grocery list ("Sabzi & Fruit", "Kiryana & Daal", "Dairy, Eggs & Meat", "Bakery & Staples") with realistic Pakistani quantities and PKR cost estimates (set `checked` to false).
"""


class GeneratedPlanPayload(BaseModel):
    meals: list[GeneratedMealSlot]
    grocery_list: list[GroceryItem]


class SmartSwapPayload(BaseModel):
    meal: GeneratedMealSlot
    grocery_list: list[GroceryItem]


def _validate_plan_constraints(
    payload: GeneratedPlanPayload,
    budget_pkr: int,
    cooking_days_per_week: int,
) -> list[str]:
    """Validate generated plan against PKR budget, slot count, and leftover rules."""
    errors: list[str] = []
    total_pkr = sum(max(0, item.est_pkr) for item in payload.grocery_list)
    if total_pkr > budget_pkr:
        errors.append(
            f"Total grocery est_pkr is PKR {total_pkr}, which exceeds the weekly budget of PKR {budget_pkr}."
        )
    if len(payload.meals) != 21:
        errors.append(f"Expected 21 meal slots (7 days x 3 meals), got {len(payload.meals)}.")
    if cooking_days_per_week < 7 and not any(m.is_leftover for m in payload.meals):
        errors.append(
            f"User cooks {cooking_days_per_week} days/week, so non-cooking days must include `is_leftover: true` batch-reused dishes."
        )
    return errors


def _rebalance_grocery_to_budget(grocery_list: list[GroceryItem], budget_pkr: int) -> list[GroceryItem]:
    """Deterministic fallback safeguard if a repaired plan still slightly exceeds budget."""
    total = sum(max(0, item.est_pkr) for item in grocery_list)
    if total <= budget_pkr or total == 0:
        return grocery_list
    scale = budget_pkr / total
    adjusted: list[GroceryItem] = []
    running = 0
    for idx, item in enumerate(grocery_list):
        if idx == len(grocery_list) - 1:
            est = max(0, budget_pkr - running)
        else:
            est = max(10, int(round(item.est_pkr * scale)))
            running += est
        adjusted.append(item.model_copy(update={"est_pkr": est}))
    return adjusted


def generate_weekly_plan(
    profile: dict,
    past_meals: list[dict],
    budget_pkr: int,
    cooking_days_per_week: int,
    goal: str,
    dislikes: list[str],
    low_nutrients: list[str] | None = None,
) -> GeneratedPlanPayload:
    client = get_genai_client()
    settings = get_settings()

    past_summary = [
        f"{m.get('meal_type')}: {m.get('raw_input') or 'Logged meal'} ({m.get('total_calories', 0)} kcal, {m.get('total_protein_g', 0)}g protein)"
        for m in past_meals[:25]
    ]
    deficiency_line = (
        f"Detected 7-Day Deficiencies to fix: {', '.join(low_nutrients)}"
        if low_nutrients
        else "Detected 7-Day Deficiencies to fix: General macro & micronutrient balance"
    )

    prompt = f"""
Create a 7-day meal plan (day_index 0 to 6, covering breakfast, lunch, dinner each day = 21 slots).
User Targets: {profile.get('daily_calorie_target', 2000)} kcal/day, {profile.get('daily_protein_g', 90)}g protein/day, {profile.get('daily_iron_mg', 14)}mg iron/day, {profile.get('daily_fiber_g', 28)}g fiber/day.
{deficiency_line}
Long-term constraints: {profile.get('dietary_constraints', [])}
Goal: {goal}
Weekly Grocery Budget: PKR {budget_pkr} (STRICT MAX: sum of grocery_list est_pkr <= {budget_pkr})
Cooking days per week: {cooking_days_per_week} (use `is_leftover: true` on non-cooking days!)
Dislikes / Avoid: {dislikes}
User's recent meal history for familiarity:
{chr(10).join(past_summary) if past_summary else 'No history yet; use classic balanced Pakistani home meals.'}
"""

    response = generate_content_with_retry(
        client,
        model=settings.gemini_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=PLANNER_SYSTEM_PROMPT,
            response_mime_type="application/json",
            response_schema=GeneratedPlanPayload,
            temperature=0.4,
        ),
    )
    payload = validate_gemini_json(response, GeneratedPlanPayload)

    errors = _validate_plan_constraints(payload, budget_pkr, cooking_days_per_week)
    if errors:
        repair_prompt = f"""
Your previous weekly plan violated these constraints:
{chr(10).join(f'- {e}' for e in errors)}

Previous JSON output:
{payload.model_dump_json()}

Repair the plan and grocery_list so that:
1. Exactly 21 slots exist (day_index 0..6, breakfast/lunch/dinner).
2. Sum of grocery_list est_pkr is <= {budget_pkr} PKR (swap expensive cuts/quantities for affordable Pakistani staples if needed).
3. If cooking_days_per_week < 7 ({cooking_days_per_week}), non-cooking lunch/dinner slots reuse leftovers (`is_leftover: true`).
"""
        repair_res = generate_content_with_retry(
            client,
            model=settings.gemini_model,
            contents=repair_prompt,
            config=types.GenerateContentConfig(
                system_instruction=PLANNER_SYSTEM_PROMPT,
                response_mime_type="application/json",
                response_schema=GeneratedPlanPayload,
                temperature=0.2,
            ),
        )
        payload = validate_gemini_json(repair_res, GeneratedPlanPayload)

    if sum(max(0, item.est_pkr) for item in payload.grocery_list) > budget_pkr:
        payload = GeneratedPlanPayload(
            meals=payload.meals,
            grocery_list=_rebalance_grocery_to_budget(payload.grocery_list, budget_pkr),
        )

    return payload


def smart_swap_meal(
    current_meal: dict,
    profile: dict,
    past_meals: list[dict],
    current_grocery_list: list[dict] | None = None,
    budget_pkr: int | None = None,
    reason: str | None = None,
) -> SmartSwapPayload:
    client = get_genai_client()
    settings = get_settings()

    past_dishes = list({m.get("raw_input") for m in past_meals if m.get("raw_input")})[:15]
    grocery_preview = current_grocery_list or []
    budget_clause = f"Keep total grocery_list est_pkr <= PKR {budget_pkr}." if budget_pkr else ""

    prompt = f"""
Replace this single planned meal with a macro-equivalent Pakistani dish AND update the grocery list accordingly:
- Current dish: {current_meal.get('dish_name')} ({current_meal.get('meal_type')}, day {current_meal.get('day_index')})
- Target calories: ~{current_meal.get('est_calories', 500)} kcal, protein: ~{current_meal.get('est_protein_g', 22)}g
- User reason for swap: {reason or 'Wants variety'}
- User constraints: {profile.get('dietary_constraints', [])}
- Past dishes they like: {past_dishes}
- Current grocery list JSON: {grocery_preview}
{budget_clause}
Rules:
1. Keep day_index={current_meal.get('day_index')} and meal_type="{current_meal.get('meal_type')}".
2. In `grocery_list`, remove or adjust ingredients specific to "{current_meal.get('dish_name')}" and add/update ingredients needed for the new dish, preserving existing `checked` flags on unchanged items.
"""
    response = generate_content_with_retry(
        client,
        model=settings.gemini_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=PLANNER_SYSTEM_PROMPT,
            response_mime_type="application/json",
            response_schema=SmartSwapPayload,
            temperature=0.4,
        ),
    )
    payload = validate_gemini_json(response, SmartSwapPayload)
    if budget_pkr and sum(max(0, item.est_pkr) for item in payload.grocery_list) > budget_pkr:
        payload = SmartSwapPayload(
            meal=payload.meal,
            grocery_list=_rebalance_grocery_to_budget(payload.grocery_list, budget_pkr),
        )
    return payload
