from typing import Optional
from google.genai import types
from supabase import Client
from app.agents import generate_content_with_retry, get_genai_client, validate_gemini_json
from app.config import get_settings
from app.schemas import ExplainGapResponse, FixDayResponse
from app.time_utils import pkt_day_start_utc, pkt_today

GAP_ANALYST_SYSTEM_PROMPT = """
You are a Pakistani nutritionist & meal-rescue agent.
You have tools to inspect the user's Supabase profile targets, today's logged meals (in Pakistan Standard Time UTC+5), their last 7 days of meal history, and their active weekly meal plan.
Always call the tools first to ground your advice in the user's ACTUAL data before answering.
Recommend practical, affordable Pakistani home foods (e.g., boiled eggs, dahi, kala chana, palak, daal mash, guava, roasted chana, lassi) and reuse dishes from their own past meals or planned meals when possible.
Avoid expensive Western defaults like kale, quinoa, or salmon unless the user already eats them.
"""


def _build_supabase_tools(supabase: Client, user_id: str):
    def get_user_profile() -> dict:
        """Fetch the user's daily macro/micronutrient targets and dietary constraints."""
        res = supabase.table("profiles").select("*").eq("id", user_id).limit(1).execute()
        return res.data[0] if res.data else {}

    def get_today_meals() -> list[dict]:
        """Fetch all meals logged by the user today in Pakistan Standard Time (UTC+5)."""
        today_start_utc = pkt_day_start_utc(days_ago=0)
        res = (
            supabase.table("meals")
            .select("meal_type, raw_input, total_calories, total_protein_g, total_carbs_g, total_fat_g, total_fiber_g, total_iron_mg, total_calcium_mg, total_vit_d_mcg, logged_at")
            .eq("user_id", user_id)
            .gte("logged_at", today_start_utc.isoformat())
            .order("logged_at", desc=False)
            .execute()
        )
        return res.data or []

    def get_recent_meals(days: int) -> list[dict]:
        """Fetch the user's logged meals over the past N days (in PKT)."""
        since_utc = pkt_day_start_utc(days_ago=max(0, days - 1))
        res = (
            supabase.table("meals")
            .select("meal_type, raw_input, total_calories, total_protein_g, total_carbs_g, total_fat_g, total_fiber_g, total_iron_mg, total_calcium_mg, total_vit_d_mcg, logged_at")
            .eq("user_id", user_id)
            .gte("logged_at", since_utc.isoformat())
            .order("logged_at", desc=True)
            .limit(40)
            .execute()
        )
        return res.data or []

    def get_active_weekly_plan() -> dict:
        """Fetch the user's latest weekly Ghar-Ka-Khana meal plan and planned slots if one exists."""
        plan_res = (
            supabase.table("weekly_plans")
            .select("id, week_start, budget_pkr, cooking_days_per_week")
            .eq("user_id", user_id)
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        if not plan_res.data:
            return {}
        plan = plan_res.data[0]
        slots_res = (
            supabase.table("planned_meals")
            .select("day_index, meal_type, dish_name, is_leftover, est_calories, est_protein_g, est_iron_mg")
            .eq("plan_id", plan["id"])
            .order("day_index", desc=False)
            .execute()
        )
        return {**plan, "meals": slots_res.data or []}

    return [get_user_profile, get_today_meals, get_recent_meals, get_active_weekly_plan]


def run_fix_my_day_agent(supabase: Client, user_id: str) -> FixDayResponse:
    client = get_genai_client()
    settings = get_settings()
    tools = _build_supabase_tools(supabase, user_id)

    prompt = (
        f"Today's date in PKT is {pkt_today().isoformat()}. "
        "Inspect the user's profile targets, today's logged meals, recent 7-day meal history, and active weekly plan using your tools. "
        "Calculate remaining calories and protein for today, and provide 2 to 3 concrete, actionable fixes for later today "
        "(either a past meal they enjoyed, an item from their weekly plan, or a quick local add-on like boiled eggs, dahi, or chana). "
        "For each suggestion, include realistic `meal_type` (usually 'dinner' or 'snack') and complete nutrient additions "
        "(adds_calories, adds_protein_g, adds_iron_mg, adds_fiber_g, adds_calcium_mg, adds_vit_d_mcg) so the user can 1-click log it."
    )
    response = generate_content_with_retry(
        client,
        model=settings.gemini_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=GAP_ANALYST_SYSTEM_PROMPT,
            tools=tools,
            response_mime_type="application/json",
            response_schema=FixDayResponse,
            temperature=0.3,
        ),
    )
    return validate_gemini_json(response, FixDayResponse)


def run_explain_gap_agent(
    supabase: Client, user_id: str, nutrient: str, target_date: Optional[str] = None
) -> ExplainGapResponse:
    client = get_genai_client()
    settings = get_settings()
    tools = _build_supabase_tools(supabase, user_id)

    date_clause = f" especially around {target_date}" if target_date else ""
    prompt = (
        f"Use your tools to inspect the user's profile and 7-day meal history. "
        f"Explain why their '{nutrient}' intake is low{date_clause}, list up to 3 meals from their past history "
        f"that can help fill this gap, and suggest 2-3 cheap local Pakistani grocery/meal fixes."
    )
    response = generate_content_with_retry(
        client,
        model=settings.gemini_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=GAP_ANALYST_SYSTEM_PROMPT,
            tools=tools,
            response_mime_type="application/json",
            response_schema=ExplainGapResponse,
            temperature=0.3,
        ),
    )
    return validate_gemini_json(response, ExplainGapResponse)
