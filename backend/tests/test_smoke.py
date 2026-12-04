from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from fastapi import HTTPException
from google.genai import _transformers as genai_transformers
from google.genai import errors as genai_errors
from google.genai import types
import pytest
from app.agents import generate_content_with_retry, validate_gemini_json
from app.agents.gap_analyst import _build_supabase_tools
from app.agents.meal_analyzer import analyze_meal_multimodal
from app.agents.meal_planner import (
    GeneratedPlanPayload,
    SmartSwapPayload,
    _rebalance_grocery_to_budget,
    _validate_plan_constraints,
)
from app.auth import AuthenticatedUser
from app.main import health
from app.routers.analytics import aggregate_heatmap
from app.routers.meals import (
    MAX_IMAGE_UPLOAD_BYTES,
    commit_meal,
    delete_meal,
    group_meals_by_day,
    upload_meal_image,
)
from app.routers.profile import ProfileUpdateRequest
from app.schemas import (
    ClarifierDelta,
    ExplainGapResponse,
    FixDayResponse,
    GeneratedMealSlot,
    GroceryItem,
    MealAnalyzeResponse,
    MealCommitRequest,
    MealItemEstimate,
    NutrientTargets,
)
from app.time_utils import pkt_today, to_pkt_date_str


def test_health_endpoint():
    body = health()
    assert body["status"] == "ok"
    assert "model" in body


def test_aggregate_heatmap_flags_low_nutrients():
    today_str = pkt_today().isoformat()
    today = f"{today_str}T12:00:00+05:00"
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
        SmartSwapPayload,
        GeneratedMealSlot,
    ]:
        transformed = genai_transformers.t_schema(dummy_client, schema_cls)
        assert transformed is not None


def test_gemini_tool_declarations_have_no_unsupported_defaults():
    dummy_client = SimpleNamespace(vertexai=False)
    tools = _build_supabase_tools(supabase=None, user_id="00000000-0000-0000-0000-000000000001")
    transformed = genai_transformers.t_tools(dummy_client, tools)
    assert len(transformed) == 1
    assert len(transformed[0].function_declarations) == 4


def test_group_meals_by_day_includes_all_meals_per_day():
    today = pkt_today()
    yesterday = today - timedelta(days=1)
    today_am = f"{today.isoformat()}T08:00:00+05:00"
    today_pm = f"{today.isoformat()}T19:00:00+05:00"
    yesterday_noon = f"{yesterday.isoformat()}T12:00:00+05:00"
    meals = [
        {
            "id": "m2",
            "meal_type": "dinner",
            "logged_at": today_pm,
            "raw_input": "Daal Chana + 2 Roti",
            "total_calories": 540,
            "total_protein_g": 22,
            "meal_items": [{"item_name": "Daal Chana", "calories": 320, "protein_g": 14}],
        },
        {
            "id": "m1",
            "meal_type": "breakfast",
            "logged_at": today_am,
            "raw_input": "2 Boiled Eggs + Chai",
            "total_calories": 310,
            "total_protein_g": 15,
            "meal_items": [],
        },
        {
            "id": "m0",
            "meal_type": "lunch",
            "logged_at": yesterday_noon,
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


class _FakeDeleteQuery:
    def __init__(self, rows: list[dict]):
        self._rows = rows
        self._filters: list[tuple[str, str]] = []

    def delete(self):
        return self

    def eq(self, col: str, val: str):
        self._filters.append((col, val))
        return self

    def execute(self):
        matched = [
            r for r in self._rows
            if all(r.get(col) == val for col, val in self._filters)
        ]
        self._rows[:] = [r for r in self._rows if r not in matched]
        return SimpleNamespace(data=matched)


class _FakeSupabase:
    def __init__(self, rows: list[dict]):
        self._rows = rows

    def table(self, name: str):
        assert name == "meals"
        return _FakeDeleteQuery(self._rows)


def test_delete_meal_removes_matching_user_meal(monkeypatch):
    rows = [{"id": "meal-1", "user_id": "user-1"}, {"id": "meal-2", "user_id": "user-2"}]
    monkeypatch.setattr("app.routers.meals.get_supabase_client", lambda: _FakeSupabase(rows))

    user_1 = AuthenticatedUser(id="user-1", email="u1@example.com", display_name="User 1")
    result = delete_meal(meal_id="meal-1", current_user=user_1)
    assert result == {"deleted": True, "meal_id": "meal-1"}
    assert [r["id"] for r in rows] == ["meal-2"]


def test_delete_meal_raises_404_when_missing_or_other_user(monkeypatch):
    rows = [{"id": "meal-2", "user_id": "user-2"}]
    monkeypatch.setattr("app.routers.meals.get_supabase_client", lambda: _FakeSupabase(rows))

    user_1 = AuthenticatedUser(id="user-1", email="u1@example.com", display_name="User 1")
    with pytest.raises(HTTPException) as exc:
        delete_meal(meal_id="meal-2", current_user=user_1)
    assert exc.value.status_code == 404
    assert len(rows) == 1


def test_to_pkt_date_str_shifts_late_utc_into_next_pkt_day():
    assert to_pkt_date_str("2026-12-03T20:30:00+00:00") == "2026-12-04"


def test_commit_meal_applies_negative_clarifier_deltas(monkeypatch):
    inserted_meals: list[dict] = []
    inserted_items: list[dict] = []

    class _Table:
        def __init__(self, name: str):
            self._name = name
            self._payload = None

        def upsert(self, payload, **_kwargs):
            return self

        def insert(self, payload):
            self._payload = payload
            return self

        def execute(self):
            if self._name == "meals" and self._payload is not None:
                row = {**self._payload, "id": "meal-123"}
                inserted_meals.append(row)
                return SimpleNamespace(data=[row])
            if self._name == "meal_items" and self._payload is not None:
                inserted_items.extend(self._payload)
                return SimpleNamespace(data=self._payload)
            return SimpleNamespace(data=[])

    class _Supabase:
        def table(self, name: str):
            return _Table(name)

    monkeypatch.setattr("app.routers.meals.get_supabase_client", lambda: _Supabase())
    user = AuthenticatedUser(id="u1", email="u1@example.com", display_name="U1")
    res = commit_meal(
        MealCommitRequest(
            meal_type="lunch",
            input_mode="text",
            raw_input="Daal Chana + 2 Roti",
            clarifier_answers={"oil": "Light Oil (-80 kcal)"},
            clarifier_deltas=ClarifierDelta(
                calorie_delta=-80,
                fat_delta_g=-9,
                carbs_delta_g=0,
                protein_delta_g=0,
            ),
            items=[
                MealItemEstimate(
                    item_name="Daal Chana",
                    portion_label="1 cup",
                    multiplier=1.0,
                    calories=320,
                    protein_g=16,
                    carbs_g=45,
                    fat_g=12,
                    fiber_g=8,
                    iron_mg=3.5,
                    calcium_mg=50,
                    vit_d_mcg=0,
                    confidence=0.9,
                )
            ],
        ),
        current_user=user,
    )
    assert res["totals"]["total_calories"] == 240.0
    assert res["totals"]["total_fat_g"] == 3.0
    assert inserted_meals[0]["total_calories"] == 240.0


def test_planner_constraint_validation_and_budget_rebalance():
    slots = [
        GeneratedMealSlot(
            day_index=d,
            meal_type=mt,
            dish_name="Daal Chana + Roti",
            is_leftover=False,
            reason="High protein",
            est_calories=520,
            est_protein_g=22,
            est_iron_mg=3.8,
        )
        for d in range(7)
        for mt in ("breakfast", "lunch", "dinner")
    ]
    groceries = [
        GroceryItem(category="Kiryana & Daal", item="Daal Chana", qty="2 kg", est_pkr=3000, checked=False),
        GroceryItem(category="Dairy, Eggs & Meat", item="Chicken", qty="3 kg", est_pkr=4500, checked=False),
    ]
    payload = GeneratedPlanPayload(meals=slots, grocery_list=groceries)
    errors = _validate_plan_constraints(payload, budget_pkr=6000, cooking_days_per_week=4)
    assert len(errors) == 2

    rebalanced = _rebalance_grocery_to_budget(groceries, budget_pkr=6000)
    assert sum(g.est_pkr for g in rebalanced) <= 6000


def test_gemini_retries_503_unavailable_with_exponential_backoff():
    calls = 0
    delays: list[float] = []

    class _FakeModels:
        def generate_content(self, **_kwargs):
            nonlocal calls
            calls += 1
            if calls < 3:
                raise genai_errors.ServerError(
                    503, {"error": {"code": 503, "status": "UNAVAILABLE", "message": "Overloaded"}}
                )
            return SimpleNamespace(text='{"detected_summary": "Chai", "items": [], "clarifier_questions": [], "notes": "ok"}')

    fake_client = SimpleNamespace(models=_FakeModels())
    res = generate_content_with_retry(
        fake_client,
        model="gemini-3.5-flash-lite",
        contents=["1 cup chai"],
        config=types.GenerateContentConfig(),
        max_retries=3,
        base_delay=1.0,
        sleep_fn=delays.append,
    )
    parsed = validate_gemini_json(res, MealAnalyzeResponse)
    assert calls == 3
    assert delays == [1.0, 2.0]
    assert parsed.detected_summary == "Chai"


def test_gemini_503_exhaustion_maps_to_http_503():
    delays: list[float] = []

    class _Always503Models:
        def generate_content(self, **_kwargs):
            raise genai_errors.ServerError(
                503, {"error": {"code": 503, "status": "UNAVAILABLE", "message": "Still overloaded"}}
            )

    fake_client = SimpleNamespace(models=_Always503Models())
    with pytest.raises(HTTPException) as exc:
        generate_content_with_retry(
            fake_client,
            model="gemini-3.5-flash-lite",
            contents=["test"],
            config=types.GenerateContentConfig(),
            max_retries=2,
            base_delay=0.5,
            sleep_fn=delays.append,
        )
    assert exc.value.status_code == 503
    assert delays == [0.5, 1.0]


def test_gemini_non_503_api_error_maps_to_502_without_retry():
    calls = 0

    class _BadGatewayModels:
        def generate_content(self, **_kwargs):
            nonlocal calls
            calls += 1
            raise genai_errors.ClientError(
                400, {"error": {"code": 400, "status": "INVALID_ARGUMENT", "message": "Bad request"}}
            )

    fake_client = SimpleNamespace(models=_BadGatewayModels())
    with pytest.raises(HTTPException) as exc:
        generate_content_with_retry(
            fake_client,
            model="gemini-3.5-flash-lite",
            contents=["test"],
            config=types.GenerateContentConfig(),
            max_retries=3,
            sleep_fn=lambda _d: None,
        )
    assert exc.value.status_code == 502
    assert calls == 1


def test_validate_gemini_json_guards_none_text():
    with pytest.raises(HTTPException) as exc:
        validate_gemini_json(SimpleNamespace(text=None), MealAnalyzeResponse)
    assert exc.value.status_code == 502


def _run_coro(coro):
    try:
        coro.send(None)
    except StopIteration as stop:
        return stop.value
    raise AssertionError("Coroutine yielded unexpectedly")


class _FakeUploadFile:
    def __init__(self, filename: str, content_type: str, data: bytes):
        self.filename = filename
        self.content_type = content_type
        self._data = data

    async def read(self, size: int = -1) -> bytes:
        return self._data if size < 0 else self._data[:size]


def test_upload_meal_image_enforces_mime_and_size_limits(monkeypatch):
    uploaded: list[dict] = []

    class _FakeBucket:
        def upload(self, path, file, file_options):
            uploaded.append({"path": path, "size": len(file), "file_options": file_options})

        def get_public_url(self, path):
            return f"https://example.supabase.co/storage/v1/object/public/meal-images/{path}"

    class _FakeStorage:
        def from_(self, bucket_name):
            assert bucket_name == "meal-images"
            return _FakeBucket()

    monkeypatch.setattr(
        "app.routers.meals.get_supabase_client",
        lambda: SimpleNamespace(storage=_FakeStorage()),
    )
    user = AuthenticatedUser(id="user-1", email="u1@example.com", display_name="User 1")

    bad_mime = _FakeUploadFile(
        filename="xss.svg",
        content_type="image/svg+xml",
        data=b"<svg></svg>",
    )
    with pytest.raises(HTTPException) as mime_exc:
        _run_coro(upload_meal_image(image=bad_mime, current_user=user))
    assert mime_exc.value.status_code == 415

    empty_file = _FakeUploadFile(
        filename="empty.jpg",
        content_type="image/jpeg",
        data=b"",
    )
    with pytest.raises(HTTPException) as empty_exc:
        _run_coro(upload_meal_image(image=empty_file, current_user=user))
    assert empty_exc.value.status_code == 400

    oversized = _FakeUploadFile(
        filename="huge.jpg",
        content_type="image/jpeg",
        data=b"x" * (MAX_IMAGE_UPLOAD_BYTES + 1),
    )
    with pytest.raises(HTTPException) as size_exc:
        _run_coro(upload_meal_image(image=oversized, current_user=user))
    assert size_exc.value.status_code == 413

    valid_png = _FakeUploadFile(
        filename="malicious.html",
        content_type="image/png",
        data=b"\x89PNG\r\n\x1a\nfake-png-body",
    )
    res = _run_coro(upload_meal_image(image=valid_png, current_user=user))
    assert res["image_url"].endswith(".png")
    assert len(uploaded) == 1
    assert uploaded[0]["path"].startswith("user-1/")
    assert uploaded[0]["path"].endswith(".png")
    assert uploaded[0]["file_options"] == {"content-type": "image/png"}
