from datetime import timedelta
from typing import Optional
import uuid
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from app.agents.meal_analyzer import analyze_meal_multimodal
from app.auth import AuthenticatedUser, get_current_user
from app.db import get_supabase_client
from app.schemas import (
    LoggedMealRecord,
    MealAnalyzeResponse,
    MealCommitRequest,
    WeeklyMealDay,
    WeeklyMealLogResponse,
)
from app.time_utils import pkt_day_start_utc, pkt_now, pkt_today, to_pkt_date_str

router = APIRouter(prefix="/api/meals", tags=["meals"])

ALLOWED_IMAGE_MIME_TYPES: dict[str, tuple[str, str]] = {
    "image/jpeg": ("jpg", "image/jpeg"),
    "image/jpg": ("jpg", "image/jpeg"),
    "image/png": ("png", "image/png"),
    "image/webp": ("webp", "image/webp"),
    "image/heic": ("heic", "image/heic"),
    "image/heif": ("heif", "image/heif"),
    "image/gif": ("gif", "image/gif"),
}
MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB


@router.post("/analyze", response_model=MealAnalyzeResponse)
async def analyze_meal(
    text_input: Optional[str] = Form(default=None),
    image: Optional[UploadFile] = File(default=None),
    audio: Optional[UploadFile] = File(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    image_bytes = await image.read() if image else None
    image_mime = image.content_type if image else None
    audio_bytes = await audio.read() if audio else None
    audio_mime = audio.content_type if audio else None

    if not text_input and not image_bytes and not audio_bytes:
        raise HTTPException(
            status_code=400,
            detail="Provide at least a meal description, photo, or voice recording.",
        )

    dietary_constraints: list[str] = []
    recent_dishes: list[str] = []
    try:
        supabase = get_supabase_client()
        prof_res = (
            supabase.table("profiles")
            .select("dietary_constraints")
            .eq("id", current_user.id)
            .limit(1)
            .execute()
        )
        if prof_res.data:
            dietary_constraints = prof_res.data[0].get("dietary_constraints") or []
        meals_res = (
            supabase.table("meals")
            .select("raw_input")
            .eq("user_id", current_user.id)
            .order("logged_at", desc=True)
            .limit(10)
            .execute()
        )
        recent_dishes = [
            str(m["raw_input"]) for m in (meals_res.data or []) if m.get("raw_input")
        ]
    except Exception:
        pass

    return analyze_meal_multimodal(
        text_input=text_input,
        image_bytes=image_bytes,
        image_mime=image_mime,
        audio_bytes=audio_bytes,
        audio_mime=audio_mime,
        dietary_constraints=dietary_constraints,
        recent_dishes=recent_dishes,
    )


@router.post("/upload-image")
async def upload_meal_image(
    image: UploadFile = File(...),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    content_type = (image.content_type or "").split(";")[0].strip().lower()
    if content_type not in ALLOWED_IMAGE_MIME_TYPES:
        raise HTTPException(
            status_code=415,
            detail="Unsupported image format. Allowed types: JPEG, PNG, WebP, HEIC, HEIF, GIF.",
        )

    raw = await image.read(MAX_IMAGE_UPLOAD_BYTES + 1)
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")
    if len(raw) > MAX_IMAGE_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Image exceeds maximum allowed size of {MAX_IMAGE_UPLOAD_BYTES // (1024 * 1024)} MB.",
        )

    ext, normalized_mime = ALLOWED_IMAGE_MIME_TYPES[content_type]
    supabase = get_supabase_client()
    path = f"{current_user.id}/{uuid.uuid4()}.{ext}"
    supabase.storage.from_("meal-images").upload(
        path=path,
        file=raw,
        file_options={"content-type": normalized_mime},
    )
    public_url = supabase.storage.from_("meal-images").get_public_url(path)
    return {"image_url": public_url}


@router.post("/commit")
def commit_meal(
    payload: MealCommitRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    supabase = get_supabase_client()

    # Ensure profile exists for first-time users
    supabase.table("profiles").upsert({"id": current_user.id}, on_conflict="id").execute()

    delta = payload.clarifier_deltas
    totals = {
        "total_calories": max(
            0.0,
            round(
                sum(i.calories * i.multiplier for i in payload.items)
                + (delta.calorie_delta if delta else 0.0),
                1,
            ),
        ),
        "total_protein_g": max(
            0.0,
            round(
                sum(i.protein_g * i.multiplier for i in payload.items)
                + (delta.protein_delta_g if delta else 0.0),
                1,
            ),
        ),
        "total_carbs_g": max(
            0.0,
            round(
                sum(i.carbs_g * i.multiplier for i in payload.items)
                + (delta.carbs_delta_g if delta else 0.0),
                1,
            ),
        ),
        "total_fat_g": max(
            0.0,
            round(
                sum(i.fat_g * i.multiplier for i in payload.items)
                + (delta.fat_delta_g if delta else 0.0),
                1,
            ),
        ),
        "total_fiber_g": max(0.0, round(sum(i.fiber_g * i.multiplier for i in payload.items), 1)),
        "total_iron_mg": max(0.0, round(sum(i.iron_mg * i.multiplier for i in payload.items), 2)),
        "total_calcium_mg": max(0.0, round(sum(i.calcium_mg * i.multiplier for i in payload.items), 1)),
        "total_vit_d_mcg": max(0.0, round(sum(i.vit_d_mcg * i.multiplier for i in payload.items), 2)),
    }

    meal_row = {
        "user_id": current_user.id,
        "meal_type": payload.meal_type,
        "input_mode": payload.input_mode,
        "raw_input": payload.raw_input,
        "image_url": payload.image_url,
        "clarifier_answers": payload.clarifier_answers,
        "logged_at": (payload.logged_at or pkt_now()).isoformat(),
        **totals,
    }
    inserted = supabase.table("meals").insert(meal_row).execute()
    meal_id = inserted.data[0]["id"]

    item_rows = [
        {
            "meal_id": meal_id,
            "item_name": item.item_name,
            "portion_label": item.portion_label,
            "multiplier": item.multiplier,
            "calories": round(item.calories * item.multiplier, 1),
            "protein_g": round(item.protein_g * item.multiplier, 1),
            "carbs_g": round(item.carbs_g * item.multiplier, 1),
            "fat_g": round(item.fat_g * item.multiplier, 1),
            "fiber_g": round(item.fiber_g * item.multiplier, 1),
            "iron_mg": round(item.iron_mg * item.multiplier, 2),
            "calcium_mg": round(item.calcium_mg * item.multiplier, 1),
            "vit_d_mcg": round(item.vit_d_mcg * item.multiplier, 2),
            "confidence": item.confidence,
        }
        for item in payload.items
    ]
    if item_rows:
        supabase.table("meal_items").insert(item_rows).execute()

    return {"meal_id": meal_id, "totals": totals}


@router.delete("/{meal_id}")
def delete_meal(
    meal_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    supabase = get_supabase_client()
    res = (
        supabase.table("meals")
        .delete()
        .eq("id", meal_id)
        .eq("user_id", current_user.id)
        .execute()
    )
    if not res.data:
        raise HTTPException(status_code=404, detail="Meal log not found.")
    return {"deleted": True, "meal_id": meal_id}


@router.get("/recent")
def get_recent_meals(
    limit: int = Query(default=15, le=50),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    supabase = get_supabase_client()
    res = (
        supabase.table("meals")
        .select("*, meal_items(*)")
        .eq("user_id", current_user.id)
        .order("logged_at", desc=True)
        .limit(limit)
        .execute()
    )
    return {"meals": res.data or []}


def group_meals_by_day(meals: list[dict], days: int = 7) -> WeeklyMealLogResponse:
    """Group logged meals into an ordered N-day window ending today (PKT UTC+5)."""
    today = pkt_today()
    day_map: dict[str, WeeklyMealDay] = {}
    for offset in range(days - 1, -1, -1):
        d = (today - timedelta(days=offset)).isoformat()
        day_map[d] = WeeklyMealDay(date=d)

    sorted_meals = sorted(meals, key=lambda m: str(m.get("logged_at", "")))
    for m in sorted_meals:
        logged_str = to_pkt_date_str(m.get("logged_at", ""))
        if logged_str not in day_map:
            continue
        day = day_map[logged_str]
        record = LoggedMealRecord.model_validate(
            {
                **m,
                "meal_items": m.get("meal_items") or [],
            }
        )
        day.meals.append(record)
        day.meal_count += 1
        day.total_calories = round(day.total_calories + float(record.total_calories or 0), 1)
        day.total_protein_g = round(day.total_protein_g + float(record.total_protein_g or 0), 1)
        day.total_carbs_g = round(day.total_carbs_g + float(record.total_carbs_g or 0), 1)
        day.total_fat_g = round(day.total_fat_g + float(record.total_fat_g or 0), 1)
        day.total_fiber_g = round(day.total_fiber_g + float(record.total_fiber_g or 0), 1)
        day.total_iron_mg = round(day.total_iron_mg + float(record.total_iron_mg or 0), 2)

    return WeeklyMealLogResponse(days=list(day_map.values()))


@router.get("/week", response_model=WeeklyMealLogResponse)
def get_weekly_meal_log(
    days: int = Query(default=7, ge=1, le=30),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    supabase = get_supabase_client()
    start_utc = pkt_day_start_utc(days_ago=days - 1)
    res = (
        supabase.table("meals")
        .select("*, meal_items(*)")
        .eq("user_id", current_user.id)
        .gte("logged_at", start_utc.isoformat())
        .order("logged_at", desc=False)
        .execute()
    )
    return group_meals_by_day(res.data or [], days=days)
