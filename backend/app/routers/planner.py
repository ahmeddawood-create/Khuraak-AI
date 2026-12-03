from datetime import timedelta
from fastapi import APIRouter, Depends, HTTPException
from app.agents.meal_planner import generate_weekly_plan, smart_swap_meal
from app.auth import AuthenticatedUser, get_current_user
from app.db import get_supabase_client
from app.routers.analytics import aggregate_heatmap, build_targets_from_profile
from app.schemas import (
    GroceryItem,
    GroceryListUpdateRequest,
    PlannedMealSlot,
    PlannerGenerateRequest,
    SwapMealRequest,
    SwapMealResponse,
    WeeklyPlanResponse,
)
from app.time_utils import pkt_day_start_utc, pkt_today

router = APIRouter(prefix="/api/planner", tags=["planner"])


@router.get("/latest")
def get_latest_plan(current_user: AuthenticatedUser = Depends(get_current_user)):
    supabase = get_supabase_client()
    plan_res = (
        supabase.table("weekly_plans")
        .select("*")
        .eq("user_id", current_user.id)
        .order("created_at", desc=True)
        .limit(1)
        .execute()
    )
    if not plan_res.data:
        return {"plan": None}

    plan = plan_res.data[0]
    meals_res = (
        supabase.table("planned_meals")
        .select("*")
        .eq("plan_id", plan["id"])
        .order("day_index", desc=False)
        .execute()
    )
    return {
        "plan": WeeklyPlanResponse(
            plan_id=plan["id"],
            week_start=str(plan["week_start"]),
            budget_pkr=int(plan.get("budget_pkr") or 6000),
            cooking_days_per_week=int(plan.get("cooking_days_per_week") or 4),
            meals=[PlannedMealSlot(**m) for m in (meals_res.data or [])],
            grocery_list=[GroceryItem(**g) for g in (plan.get("grocery_list") or [])],
        )
    }


@router.post("/generate", response_model=WeeklyPlanResponse)
def create_weekly_plan(
    payload: PlannerGenerateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    supabase = get_supabase_client()
    supabase.table("profiles").upsert({"id": current_user.id}, on_conflict="id").execute()

    prof_res = supabase.table("profiles").select("*").eq("id", current_user.id).limit(1).execute()
    profile = prof_res.data[0] if prof_res.data else {}

    meals_res = (
        supabase.table("meals")
        .select("*")
        .eq("user_id", current_user.id)
        .order("logged_at", desc=True)
        .limit(30)
        .execute()
    )
    past_meals = meals_res.data or []

    # Feed detected 7-day deficiencies from the Deficiency Radar into the planner
    since_7d = pkt_day_start_utc(days_ago=6).isoformat()
    week_meals_res = (
        supabase.table("meals")
        .select("*")
        .eq("user_id", current_user.id)
        .gte("logged_at", since_7d)
        .execute()
    )
    heatmap = aggregate_heatmap(
        week_meals_res.data or [],
        build_targets_from_profile(profile),
        days=7,
    )

    generated = generate_weekly_plan(
        profile=profile,
        past_meals=past_meals,
        budget_pkr=payload.budget_pkr,
        cooking_days_per_week=payload.cooking_days_per_week,
        goal=payload.goal,
        dislikes=payload.dislikes,
        low_nutrients=heatmap.low_nutrients,
    )

    today = pkt_today()
    next_monday = payload.week_start or (today + timedelta(days=(7 - today.weekday()) % 7))

    plan_insert = (
        supabase.table("weekly_plans")
        .insert(
            {
                "user_id": current_user.id,
                "week_start": next_monday.isoformat(),
                "budget_pkr": payload.budget_pkr,
                "cooking_days_per_week": payload.cooking_days_per_week,
                "qa_preferences": {"goal": payload.goal, "dislikes": payload.dislikes},
                "grocery_list": [g.model_dump() for g in generated.grocery_list],
            }
        )
        .execute()
    )
    plan_id = plan_insert.data[0]["id"]

    slot_rows = [
        {
            "plan_id": plan_id,
            "day_index": m.day_index,
            "meal_type": m.meal_type,
            "dish_name": m.dish_name,
            "is_leftover": m.is_leftover,
            "reason": m.reason,
            "est_calories": m.est_calories,
            "est_protein_g": m.est_protein_g,
            "est_iron_mg": m.est_iron_mg,
        }
        for m in generated.meals
    ]
    inserted_slots = supabase.table("planned_meals").insert(slot_rows).execute()

    return WeeklyPlanResponse(
        plan_id=plan_id,
        week_start=next_monday.isoformat(),
        budget_pkr=payload.budget_pkr,
        cooking_days_per_week=payload.cooking_days_per_week,
        meals=[PlannedMealSlot(**m) for m in (inserted_slots.data or [])],
        grocery_list=generated.grocery_list,
    )


@router.post("/swap", response_model=SwapMealResponse)
def swap_planned_meal(
    payload: SwapMealRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    supabase = get_supabase_client()
    slot_res = (
        supabase.table("planned_meals")
        .select("*")
        .eq("id", payload.planned_meal_id)
        .limit(1)
        .execute()
    )
    if not slot_res.data:
        raise HTTPException(status_code=404, detail="Planned meal not found.")
    current_slot = slot_res.data[0]

    plan_res = (
        supabase.table("weekly_plans")
        .select("id, budget_pkr, grocery_list")
        .eq("id", current_slot["plan_id"])
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )
    if not plan_res.data:
        raise HTTPException(status_code=404, detail="Planned meal not found.")
    plan_row = plan_res.data[0]

    prof_res = supabase.table("profiles").select("*").eq("id", current_user.id).limit(1).execute()
    profile = prof_res.data[0] if prof_res.data else {}

    past_res = (
        supabase.table("meals")
        .select("raw_input, total_calories, total_protein_g")
        .eq("user_id", current_user.id)
        .order("logged_at", desc=True)
        .limit(20)
        .execute()
    )
    swap_result = smart_swap_meal(
        current_meal=current_slot,
        profile=profile,
        past_meals=past_res.data or [],
        current_grocery_list=plan_row.get("grocery_list") or [],
        budget_pkr=plan_row.get("budget_pkr"),
        reason=payload.reason,
    )
    swapped = swap_result.meal
    updated_groceries = [g.model_dump() for g in swap_result.grocery_list]

    updated = (
        supabase.table("planned_meals")
        .update(
            {
                "dish_name": swapped.dish_name,
                "is_leftover": swapped.is_leftover,
                "reason": swapped.reason,
                "est_calories": swapped.est_calories,
                "est_protein_g": swapped.est_protein_g,
                "est_iron_mg": swapped.est_iron_mg,
            }
        )
        .eq("id", payload.planned_meal_id)
        .execute()
    )
    supabase.table("weekly_plans").update({"grocery_list": updated_groceries}).eq("id", plan_row["id"]).execute()

    return SwapMealResponse(
        slot=PlannedMealSlot(**updated.data[0]),
        grocery_list=swap_result.grocery_list,
    )


@router.patch("/{plan_id}/grocery")
def update_grocery_list(
    plan_id: str,
    payload: GroceryListUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    supabase = get_supabase_client()
    plan_res = (
        supabase.table("weekly_plans")
        .select("id")
        .eq("id", plan_id)
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )
    if not plan_res.data:
        raise HTTPException(status_code=404, detail="Weekly plan not found.")

    items_dump = [g.model_dump() for g in payload.grocery_list]
    supabase.table("weekly_plans").update({"grocery_list": items_dump}).eq("id", plan_id).execute()
    return {"plan_id": plan_id, "grocery_list": items_dump}
