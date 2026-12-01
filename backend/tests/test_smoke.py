from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import pytest
from google.genai import _transformers as genai_transformers
from app.agents.gap_analyst import _build_supabase_tools
from app.agents.meal_analyzer import analyze_meal_multimodal
from app.agents.meal_planner import GeneratedPlanPayload
from app.main import health
from app.routers.analytics import aggregate_heatmap
from app.routers.meals import group_meals_by_day
from app.routers.profile import ProfileUpdateRequest
from app.schemas import (
    ExplainGapResponse,
    FixDayResponse,
    GeneratedMealSlot,
    MealAnalyzeResponse,
    NutrientTargets,
)


def test_health_endpoint():
    body = health()
    assert body["status"] == "ok"
    assert "model" in body


def test_aggregate_heatmap_flags_low_nutrients():
    today = datetime.now(timezone.utc).isoformat()
    meals = [
        {
            "logged_at": today,
            "total_calories": 1500,
            "total_protein_g": 40,  # < 75% of 90
            "total_carbs_g": 210,
            "total_fat_g": 50,
            "total_fiber_g": 12,    # < 75% of 28
            "total_iron_mg": 5.0,   # < 75% of 14
            "total_calcium_mg": 800,
            "total_vit_d_mcg": 2.0, # < 75% of 15
        }
    ]
    targets = NutrientTargets()
    result = aggregate_heatmap(meals, targets, days=7)
    assert len(result.days) == 7
    assert "Protein" in result.low_nutrients
    assert "Fiber" in result.low_nutrients
    assert "Iron" in result.low_nutrients
    assert "Vitamin D" in result.low_nutrients
    assert "Calcium" not in result.low_nutrients


def test_analyze_requires_at_least_one_input():
    with pytest.raises(ValueError):
        analyze_meal_multimodal(text_input=None, image_bytes=None, audio_bytes=None)


def test_profile_update_validation():
    req = ProfileUpdateRequest(
        user_id="00000000-0000-0000-0000-000000000001",
        daily_calorie_target=2200,
        dietary_constraints=["No beef", "Home-cooked preferred"],
    )
    assert req.daily_calorie_target == 2200
    assert "No beef" in req.dietary_constraints


def test_gemini_response_schemas_have_no_unsupported_defaults():
    dummy_client = SimpleNamespace(vertexai=False)
    for schema_cls in [
        MealAnalyzeResponse,
        FixDayResponse,
        ExplainGapResponse,
        GeneratedPlanPayload,
        GeneratedMealSlot,
    ]:
        transformed = genai_transformers.t_schema(dummy_client, schema_cls)
        assert transformed is not None


def test_gemini_tool_declarations_have_no_unsupported_defaults():
    dummy_client = SimpleNamespace(vertexai=False)
    tools = _build_supabase_tools(supabase=None, user_id="00000000-0000-0000-0000-000000000001")
    transformed = genai_transformers.t_tools(dummy_client, tools)
    assert len(transformed) == 1
    assert len(transformed[0].function_declarations) == 3


def test_group_meals_by_day_includes_all_meals_per_day():
    now = datetime.now(timezone.utc)
    yesterday = (now - timedelta(days=1)).replace(hour=12, minute=0, second=0, microsecond=0)
    today_am = now.replace(hour=8, minute=0, second=0, microsecond=0)
    today_pm = now.replace(hour=19, minute=0, second=0, microsecond=0)
    meals = [
        {
            "id": "m2",
            "meal_type": "dinner",
            "logged_at": today_pm.isoformat(),
            "raw_input": "Daal Chana + 2 Roti",
            "total_calories": 540,
            "total_protein_g": 22,
            "meal_items": [{"item_name": "Daal Chana", "calories": 320, "protein_g": 14}],
        },
        {
            "id": "m1",
            "meal_type": "breakfast",
            "logged_at": today_am.isoformat(),
            "raw_input": "2 Boiled Eggs + Chai",
            "total_calories": 310,
            "total_protein_g": 15,
            "meal_items": [],
        },
        {
            "id": "m0",
            "meal_type": "lunch",
            "logged_at": yesterday.isoformat(),
            "raw_input": "Chicken Biryani",
            "total_calories": 760,
            "total_protein_g": 32,
            "meal_items": [],
        },
    ]
    res = group_meals_by_day(meals, days=7)
    assert len(res.days) == 7
    today_bucket = res.days[-1]
    assert today_bucket.meal_count == 2
    assert today_bucket.total_calories == 850
    assert today_bucket.total_protein_g == 37
    assert [m.id for m in today_bucket.meals] == ["m1", "m2"]
    assert today_bucket.meals[1].meal_items[0].item_name == "Daal Chana"
    assert res.days[-2].meal_count == 1
