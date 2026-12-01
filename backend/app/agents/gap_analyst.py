from datetime import datetime, timedelta, timezone
from typing import Optional
from google.genai import types
from supabase import Client
from app.agents import get_genai_client
from app.config import get_settings
from app.schemas import ExplainGapResponse, FixDayResponse

GAP_ANALYST_SYSTEM_PROMPT = """
You are a Pakistani nutritionist & meal-rescue agent.
You have tools to inspect the user's Supabase profile targets, today's logged meals, and their last 7 days of meal history.
Always call the tools first to ground your advice in the user's ACTUAL data before answering.
Recommend practical, affordable Pakistani home foods (e.g., boiled eggs, dahi, kala chana, palak, daal mash, guava, roasted chana, lassi) and reuse dishes from their own past meals when possible.
Avoid expensive Western defaults like kale, quinoa, or salmon unless the user already eats them.
"""


def _build_supabase_tools(supabase: Client, user_id: str):
    def get_user_profile() -> dict:
        """Fetch the user's daily macro/micronutrient targets and dietary constraints."""
        res = supabase.table("profiles").select("*").eq("id", user_id).limit(1).execute()
        return res.data[0] if res.data else {}

    def get_today_meals() -> list[dict]:
        """Fetch all meals logged by the user today (UTC date)."""
        today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
        res = (
            supabase.table("meals")
            .select("meal_type, raw_input, total_calories, total_protein_g, total_carbs_g, total_fat_g, total_fiber_g, total_iron_mg, total_calcium_mg, total_vit_d_mcg, logged_at")
            .eq("user_id", user_id)
            .gte("logged_at", today_start.isoformat())
            .order("logged_at", desc=False)
            .execute()
        )
        return res.data or []

    def get_recent_meals(days: int) -> list[dict]:
        """Fetch the user's logged meals over the past N days (e.g. 7)."""
        since = datetime.now(timezone.utc) - timedelta(days=days)
        res = (
            supabase.table("meals")
            .select("meal_type, raw_input, total_calories, total_protein_g, total_carbs_g, total_fat_g, total_fiber_g, total_iron_mg, total_calcium_mg, total_vit_d_mcg, logged_at")
            .eq("user_id", user_id)
            .gte("logged_at", since.isoformat())
            .order("logged_at", desc=True)
            .limit(40)
            .execute()
        )
        return res.data or []

    return [get_user_profile, get_today_meals, get_recent_meals]


def run_fix_my_day_agent(supabase: Client, user_id: str) -> FixDayResponse:
    client = get_genai_client()
    settings = get_settings()
    tools = _build_supabase_tools(supabase, user_id)

    prompt = (
        "Inspect the user's profile targets, today's logged meals, and recent 7-day meal history using your tools. "
        "Calculate remaining calories and protein for today, and provide 2 to 3 concrete, actionable tonight fixes "
        "(either a past meal they enjoyed or a quick local add-on like boiled eggs, dahi, or chana)."
    )
    response = client.models.generate_content(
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
    return FixDayResponse.model_validate_json(response.text)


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
    response = client.models.generate_content(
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
    return ExplainGapResponse.model_validate_json(response.text)
