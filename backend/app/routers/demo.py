from datetime import datetime, timedelta
from fastapi import APIRouter, Depends
from app.auth import AuthenticatedUser, get_current_user
from app.db import get_supabase_client
from app.time_utils import PKT_TZ, pkt_today

router = APIRouter(prefix="/api/demo", tags=["demo"])

DEMO_MEALS = [
    # (days_ago, meal_type, raw_input, cal, pro, carb, fat, fiber, iron, calc, vit_d)
    (6, "breakfast", "2 Aloo Paratha + 1 cup Doodh Patti", 680, 14, 92, 28, 6, 2.8, 160, 0.8),
    (6, "lunch", "Chicken Biryani (1 full plate) + Raita", 760, 32, 88, 28, 3, 2.5, 140, 0.4),
    (6, "dinner", "Daal Chana + 2 Roti", 540, 22, 84, 12, 11, 4.2, 70, 0.0),
    (5, "breakfast", "2 Boiled Eggs + 1 Paratha + Chai", 510, 18, 42, 26, 2, 2.1, 130, 2.2),
    (5, "lunch", "Palak Paneer + 2 Roti", 620, 24, 64, 28, 8, 6.4, 380, 0.5),
    (5, "dinner", "Chicken Karahi (medium oil) + 2 Naan", 840, 42, 76, 38, 4, 3.1, 120, 0.3),
    (4, "breakfast", "Halwa Puri (2 puri + chana)", 720, 15, 90, 34, 5, 3.0, 60, 0.0),
    (4, "lunch", "Aloo Gosht + 1.5 Roti", 610, 28, 56, 28, 4, 3.4, 80, 0.4),
    (4, "dinner", "Kala Chana Chaat + Lassi", 430, 19, 64, 9, 12, 4.8, 220, 0.6),
    (3, "breakfast", "1 Brown Bread Omelette + Chai", 390, 17, 36, 18, 4, 2.2, 110, 1.8),
    (3, "lunch", "Daal Masoor + Steamed Rice + Salad", 520, 18, 86, 10, 9, 3.9, 65, 0.0),
    (3, "dinner", "Seekh Kabab (3 pcs) + 1 Roti + Mint Chutney", 560, 36, 38, 26, 3, 3.5, 55, 0.3),
    (2, "breakfast", "Daliya (Oats/Wheat) with Milk & Dates", 410, 13, 68, 9, 7, 2.4, 260, 1.2),
    (2, "lunch", "Bhindi Masala + 2 Whole Wheat Roti", 490, 14, 72, 16, 10, 3.2, 130, 0.0),
    (2, "dinner", "Chicken Tikka Breast + 1 Roti + Dahi", 520, 44, 42, 16, 3, 2.3, 190, 0.4),
    (1, "breakfast", "2 Fried Eggs + 1 Paratha + Doodh Patti", 580, 18, 46, 32, 2, 2.0, 140, 2.1),
    (1, "lunch", "Rajma Chawal (Red Kidney Beans + Rice)", 590, 21, 96, 11, 13, 4.9, 90, 0.0),
    (1, "dinner", "Aloo Matar + 2 Roti", 510, 13, 80, 14, 9, 2.9, 75, 0.0),
    (0, "breakfast", "1 Boiled Egg + 1 Paratha + Doodh Patti", 450, 12, 46, 22, 2, 1.5, 125, 1.1),
    (0, "lunch", "Daal Chana + 2 Roti", 540, 22, 84, 12, 11, 4.2, 70, 0.0),
]


def seed_demo_meals_for_user(supabase, uid: str, display_name: str) -> dict:
    """Seed profile targets and 7 days of realistic Pakistani meals for a user."""
    supabase.table("profiles").upsert(
        {
            "id": uid,
            "display_name": display_name,
            "daily_calorie_target": 2000,
            "daily_protein_g": 90,
            "daily_carbs_g": 230,
            "daily_fat_g": 65,
            "daily_fiber_g": 28,
            "daily_iron_mg": 14,
            "daily_calcium_mg": 1000,
            "daily_vit_d_mcg": 15,
            "dietary_constraints": ["Home-cooked preferred", "Budget conscious"],
        },
        on_conflict="id",
    ).execute()

    # Clear existing demo meals for clean re-seed
    supabase.table("meals").delete().eq("user_id", uid).execute()

    today_pkt = pkt_today()
    rows = []
    for days_ago, mtype, raw, cal, pro, carb, fat, fib, iron, calc, vitd in DEMO_MEALS:
        hour = {"breakfast": 8, "lunch": 13, "dinner": 20}.get(mtype, 16)
        target_day = today_pkt - timedelta(days=days_ago)
        ts = datetime(target_day.year, target_day.month, target_day.day, hour, 30, 0, tzinfo=PKT_TZ)
        rows.append(
            {
                "user_id": uid,
                "meal_type": mtype,
                "logged_at": ts.isoformat(),
                "input_mode": "text",
                "raw_input": raw,
                "total_calories": cal,
                "total_protein_g": pro,
                "total_carbs_g": carb,
                "total_fat_g": fat,
                "total_fiber_g": fib,
                "total_iron_mg": iron,
                "total_calcium_mg": calc,
                "total_vit_d_mcg": vitd,
            }
        )
    supabase.table("meals").insert(rows).execute()
    return {"seeded_user_id": uid, "meals_inserted": len(rows)}


@router.post("/seed")
def seed_demo_data(current_user: AuthenticatedUser = Depends(get_current_user)):
    supabase = get_supabase_client()
    return seed_demo_meals_for_user(supabase, current_user.id, current_user.display_name)
