from datetime import timedelta
from fastapi import APIRouter, Depends, Query
from app.agents.gap_analyst import run_explain_gap_agent, run_fix_my_day_agent
from app.auth import AuthenticatedUser, get_current_user
from app.db import get_supabase_client
from app.schemas import (
    DailyNutrientRow,
    ExplainGapRequest,
    ExplainGapResponse,
    FixDayRequest,
    FixDayResponse,
    HeatmapResponse,
    NutrientTargets,
)
from app.time_utils import pkt_day_start_utc, pkt_today, to_pkt_date_str

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


def build_targets_from_profile(prof: dict) -> NutrientTargets:
    """Build NutrientTargets from a Supabase profiles row with sensible defaults."""
    return NutrientTargets(
        calories=float(prof.get("daily_calorie_target") or 2000),
        protein_g=float(prof.get("daily_protein_g") or 90),
        carbs_g=float(prof.get("daily_carbs_g") or 230),
        fat_g=float(prof.get("daily_fat_g") or 65),
        fiber_g=float(prof.get("daily_fiber_g") or 28),
        iron_mg=float(prof.get("daily_iron_mg") or 14),
        calcium_mg=float(prof.get("daily_calcium_mg") or 1000),
        vit_d_mcg=float(prof.get("daily_vit_d_mcg") or 15),
    )


def aggregate_heatmap(meals: list[dict], targets: NutrientTargets, days: int = 7) -> HeatmapResponse:
    today = pkt_today()
    day_map: dict[str, DailyNutrientRow] = {}
    for offset in range(days - 1, -1, -1):
        d = (today - timedelta(days=offset)).isoformat()
        day_map[d] = DailyNutrientRow(date=d)

    for m in meals:
        logged_str = to_pkt_date_str(m.get("logged_at", ""))
        if logged_str not in day_map:
            continue
        row = day_map[logged_str]
        row.calories = round(row.calories + float(m.get("total_calories") or 0), 1)
        row.protein_g = round(row.protein_g + float(m.get("total_protein_g") or 0), 1)
        row.carbs_g = round(row.carbs_g + float(m.get("total_carbs_g") or 0), 1)
        row.fat_g = round(row.fat_g + float(m.get("total_fat_g") or 0), 1)
        row.fiber_g = round(row.fiber_g + float(m.get("total_fiber_g") or 0), 1)
        row.iron_mg = round(row.iron_mg + float(m.get("total_iron_mg") or 0), 2)
        row.calcium_mg = round(row.calcium_mg + float(m.get("total_calcium_mg") or 0), 1)
        row.vit_d_mcg = round(row.vit_d_mcg + float(m.get("total_vit_d_mcg") or 0), 2)
        row.meal_count += 1

    ordered = list(day_map.values())
    logged_days = [r for r in ordered if r.meal_count > 0]
    low_nutrients: list[str] = []
    if logged_days:
        checks = [
            ("protein_g", targets.protein_g, "Protein"),
            ("fiber_g", targets.fiber_g, "Fiber"),
            ("iron_mg", targets.iron_mg, "Iron"),
            ("calcium_mg", targets.calcium_mg, "Calcium"),
            ("vit_d_mcg", targets.vit_d_mcg, "Vitamin D"),
        ]
        for attr, target, label in checks:
            avg_val = sum(getattr(r, attr) for r in logged_days) / len(logged_days)
            if avg_val < target * 0.75:
                low_nutrients.append(label)

    return HeatmapResponse(days=ordered, targets=targets, low_nutrients=low_nutrients)


@router.get("/heatmap", response_model=HeatmapResponse)
def get_heatmap(
    days: int = Query(default=7, ge=1, le=30),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    supabase = get_supabase_client()
    prof_res = supabase.table("profiles").select("*").eq("id", current_user.id).limit(1).execute()
    prof = prof_res.data[0] if prof_res.data else {}
    targets = build_targets_from_profile(prof)

    since_utc = pkt_day_start_utc(days_ago=days - 1).isoformat()
    meals_res = (
        supabase.table("meals")
        .select("*")
        .eq("user_id", current_user.id)
        .gte("logged_at", since_utc)
        .execute()
    )
    return aggregate_heatmap(meals_res.data or [], targets, days=days)


@router.post("/fix-day", response_model=FixDayResponse)
def fix_my_day(
    payload: FixDayRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    supabase = get_supabase_client()
    return run_fix_my_day_agent(supabase, current_user.id)


@router.post("/explain-gap", response_model=ExplainGapResponse)
def explain_gap(
    payload: ExplainGapRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    supabase = get_supabase_client()
    return run_explain_gap_agent(supabase, current_user.id, payload.nutrient, payload.date)
