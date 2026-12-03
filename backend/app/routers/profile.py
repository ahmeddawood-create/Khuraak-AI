from typing import Optional
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from app.auth import AuthenticatedUser, get_current_user
from app.db import get_supabase_client

router = APIRouter(prefix="/api/profile", tags=["profile"])


class ProfileUpdateRequest(BaseModel):
    user_id: Optional[str] = None
    display_name: str = "Khuraak User"
    daily_calorie_target: int = Field(default=2000, ge=800, le=6000)
    daily_protein_g: int = Field(default=90, ge=20, le=350)
    daily_carbs_g: int = Field(default=230, ge=20, le=600)
    daily_fat_g: int = Field(default=65, ge=15, le=250)
    daily_fiber_g: int = Field(default=28, ge=5, le=100)
    daily_iron_mg: float = Field(default=14, ge=1, le=100)
    daily_calcium_mg: float = Field(default=1000, ge=100, le=3000)
    daily_vit_d_mcg: float = Field(default=15, ge=1, le=100)
    dietary_constraints: list[str] = Field(default_factory=list)


@router.get("")
def get_profile(current_user: AuthenticatedUser = Depends(get_current_user)):
    supabase = get_supabase_client()
    res = supabase.table("profiles").select("*").eq("id", current_user.id).limit(1).execute()
    if res.data:
        return {"profile": res.data[0]}
    default_profile = {
        "id": current_user.id,
        "display_name": current_user.display_name,
        "daily_calorie_target": 2000,
        "daily_protein_g": 90,
        "daily_carbs_g": 230,
        "daily_fat_g": 65,
        "daily_fiber_g": 28,
        "daily_iron_mg": 14,
        "daily_calcium_mg": 1000,
        "daily_vit_d_mcg": 15,
        "dietary_constraints": [],
    }
    return {"profile": default_profile}


@router.put("")
def upsert_profile(
    payload: ProfileUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    supabase = get_supabase_client()
    row = payload.model_dump(exclude={"user_id"})
    row["id"] = current_user.id
    res = supabase.table("profiles").upsert(row, on_conflict="id").execute()
    return {"profile": res.data[0] if res.data else row}
