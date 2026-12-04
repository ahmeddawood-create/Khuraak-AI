from types import SimpleNamespace
from fastapi import HTTPException
import pytest
from app.auth import AuthenticatedUser, get_current_user
from app.config import get_settings
from app.main import app
from app.routers.auth import (
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    demo_login,
    get_me,
    login,
    refresh_session,
    register,
)
from app.routers.demo import seed_demo_data
from app.routers.meals import delete_meal, get_recent_meals
from app.routers.planner import swap_planned_meal, update_grocery_list
from app.routers.profile import ProfileUpdateRequest, get_profile, upsert_profile
from app.schemas import GroceryItem, GroceryListUpdateRequest, SwapMealRequest


class _InMemoryTable:
    def __init__(self, rows: list[dict]):
        self._rows = rows
        self._op = None
        self._filters: list[tuple[str, str]] = []
        self._payload = None
        self._limit: int | None = None

    def select(self, *_args, **_kwargs):
        self._op = "select"
        return self

    def insert(self, payload):
        self._op = "insert"
        self._payload = payload
        return self

    def upsert(self, payload, **_kwargs):
        self._op = "upsert"
        self._payload = payload
        return self

    def update(self, payload):
        self._op = "update"
        self._payload = payload
        return self

    def delete(self):
        self._op = "delete"
        return self

    def eq(self, col: str, val):
        self._filters.append((col, val))
        return self

    def gte(self, *_args, **_kwargs):
        return self

    def order(self, *_args, **_kwargs):
        return self

    def limit(self, n: int):
        self._limit = n
        return self

    def _matches(self, row: dict) -> bool:
        return all(row.get(col) == val for col, val in self._filters)

    def execute(self):
        if self._op == "select":
            matched = [r for r in self._rows if self._matches(r)]
            if self._limit is not None:
                matched = matched[: self._limit]
            return SimpleNamespace(data=matched)
        if self._op == "insert":
            items = self._payload if isinstance(self._payload, list) else [self._payload]
            self._rows.extend(items)
            return SimpleNamespace(data=items)
        if self._op == "upsert":
            items = self._payload if isinstance(self._payload, list) else [self._payload]
            for item in items:
                existing = next((r for r in self._rows if r.get("id") == item.get("id")), None)
                if existing:
                    existing.update(item)
                else:
                    self._rows.append(dict(item))
            return SimpleNamespace(data=items)
        if self._op == "update":
            matched = [r for r in self._rows if self._matches(r)]
            for r in matched:
                r.update(self._payload)
            return SimpleNamespace(data=matched)
        if self._op == "delete":
            matched = [r for r in self._rows if self._matches(r)]
            self._rows[:] = [r for r in self._rows if r not in matched]
            return SimpleNamespace(data=matched)
        return SimpleNamespace(data=[])


class _FakeAuthAdmin:
    def __init__(self, users: dict[str, dict]):
        self._users = users

    def create_user(self, attrs: dict):
        email = attrs["email"]
        if email in self._users:
            raise Exception("User already registered")
        uid = f"user-{len(self._users) + 1}"
        user_obj = SimpleNamespace(
            id=uid,
            email=email,
            email_confirmed_at="2026-12-03T00:00:00Z" if attrs.get("email_confirm") else None,
            user_metadata=attrs.get("user_metadata", {}),
        )
        self._users[email] = {"password": attrs["password"], "user": user_obj}
        return SimpleNamespace(user=user_obj)

    def list_users(self, page: int = 1, per_page: int = 100):
        all_users = [rec["user"] for rec in self._users.values()]
        start = (page - 1) * per_page
        return all_users[start : start + per_page]

    def update_user_by_id(self, uid: str, attrs: dict):
        for rec in self._users.values():
            if rec["user"].id == uid:
                if attrs.get("email_confirm"):
                    rec["user"].email_confirmed_at = "2026-12-03T00:00:00Z"
                if "password" in attrs:
                    rec["password"] = attrs["password"]
                if "user_metadata" in attrs:
                    rec["user"].user_metadata = attrs["user_metadata"]
                return SimpleNamespace(user=rec["user"])
        raise Exception("User not found")


class _FakeAuth:
    def __init__(self):
        self._users: dict[str, dict] = {}
        self.admin = _FakeAuthAdmin(self._users)

    def sign_in_with_password(self, creds: dict):
        record = self._users.get(creds["email"])
        if not record or record["password"] != creds["password"]:
            raise Exception("Invalid login credentials")
        if not getattr(record["user"], "email_confirmed_at", "confirmed"):
            raise Exception("Email not confirmed")
        token = f"token-for-{record['user'].id}"
        return SimpleNamespace(
            user=record["user"],
            session=SimpleNamespace(access_token=token, refresh_token=f"refresh-{token}"),
        )

    def get_user(self, token: str):
        if not token.startswith("token-for-"):
            raise Exception("Invalid token")
        uid = token.removeprefix("token-for-")
        for record in self._users.values():
            if record["user"].id == uid:
                return SimpleNamespace(user=record["user"])
        raise Exception("User not found")


class _FakeSupabaseClient:
    def __init__(self):
        self.auth = _FakeAuth()
        self.tables: dict[str, list[dict]] = {
            "profiles": [],
            "meals": [],
            "meal_items": [],
            "weekly_plans": [],
            "planned_meals": [],
        }

    def table(self, name: str):
        return _InMemoryTable(self.tables.setdefault(name, []))


@pytest.fixture()
def fake_supabase(monkeypatch):
    client = _FakeSupabaseClient()
    for mod in [
        "app.auth.get_supabase_client",
        "app.routers.auth.get_supabase_client",
        "app.routers.profile.get_supabase_client",
        "app.routers.meals.get_supabase_client",
        "app.routers.analytics.get_supabase_client",
        "app.routers.planner.get_supabase_client",
        "app.routers.demo.get_supabase_client",
    ]:
        monkeypatch.setattr(mod, lambda: client)
    return client


def test_all_user_data_routes_depend_on_get_current_user():
    public_paths = {
        "/health",
        "/openapi.json",
        "/docs",
        "/docs/oauth2-redirect",
        "/redoc",
        "/api/auth/register",
        "/api/auth/login",
        "/api/auth/demo",
        "/api/auth/refresh",
        "/api/auth/logout",
    }
    for route in app.routes:
        path = getattr(route, "path", None)
        dependant = getattr(route, "dependant", None)
        if not path or not dependant or path in public_paths:
            continue
        dep_calls = [d.call for d in dependant.dependencies]
        assert get_current_user in dep_calls, f"Route {path} is missing get_current_user dependency"


def test_get_current_user_rejects_missing_and_invalid_tokens(fake_supabase):
    with pytest.raises(HTTPException) as exc1:
        get_current_user(authorization=None)
    assert exc1.value.status_code == 401

    with pytest.raises(HTTPException) as exc2:
        get_current_user(authorization="Bearer invalid-token")
    assert exc2.value.status_code == 401


def test_register_login_and_per_user_data_isolation(fake_supabase):
    # Register User A
    reg_a = register(
        RegisterRequest(email="a@example.com", password="secret123", display_name="User A")
    )
    assert reg_a.access_token
    assert reg_a.user is not None
    user_a = reg_a.user

    # get_current_user resolves token_a to User A
    resolved_a = get_current_user(authorization=f"Bearer {reg_a.access_token}")
    assert resolved_a.id == user_a.id
    assert get_me(current_user=resolved_a) == {"user": resolved_a}

    # Duplicate email returns 409
    with pytest.raises(HTTPException) as dup_exc:
        register(RegisterRequest(email="a@example.com", password="secret123", display_name="User A2"))
    assert dup_exc.value.status_code == 409

    # Register User B
    reg_b = register(
        RegisterRequest(email="b@example.com", password="secret123", display_name="User B")
    )
    assert reg_b.user is not None
    user_b = reg_b.user
    assert user_a.id != user_b.id

    # Invalid login returns 401
    with pytest.raises(HTTPException) as bad_exc:
        login(LoginRequest(email="a@example.com", password="wrong-password"))
    assert bad_exc.value.status_code == 401

    # Valid login works
    good_login = login(LoginRequest(email="a@example.com", password="secret123"))
    assert good_login.user is not None
    assert good_login.user.id == user_a.id

    # Profile isolation: even if payload.user_id is spoofed, upsert_profile writes to current_user.id
    upsert_profile(
        ProfileUpdateRequest(user_id=user_b.id, display_name="A Custom Name", daily_calorie_target=2400),
        current_user=user_a,
    )
    assert get_profile(current_user=user_a)["profile"]["display_name"] == "A Custom Name"
    assert get_profile(current_user=user_b)["profile"]["display_name"] == "User B"

    # Demo seed only seeds current_user's data, never User B's
    seed_demo_data(current_user=user_a)
    assert len(get_recent_meals(limit=50, current_user=user_a)["meals"]) > 0
    assert get_recent_meals(limit=50, current_user=user_b)["meals"] == []

    # User B cannot delete User A's meal
    user_a_meal_id = "meal-a1"
    fake_supabase.tables["meals"].append(
        {
            "id": user_a_meal_id,
            "user_id": user_a.id,
            "meal_type": "lunch",
            "logged_at": "2026-12-03T12:00:00+00:00",
            "raw_input": "Daal Chana",
            "total_calories": 500,
        }
    )
    with pytest.raises(HTTPException) as del_exc:
        delete_meal(meal_id=user_a_meal_id, current_user=user_b)
    assert del_exc.value.status_code == 404

    # User B cannot swap User A's planned meal
    fake_supabase.tables["weekly_plans"].append(
        {"id": "plan-a", "user_id": user_a.id, "week_start": "2026-12-07"}
    )
    fake_supabase.tables["planned_meals"].append(
        {"id": "slot-a", "plan_id": "plan-a", "day_index": 0, "meal_type": "lunch", "dish_name": "Biryani"}
    )
    with pytest.raises(HTTPException) as swap_exc:
        swap_planned_meal(
            SwapMealRequest(user_id=user_a.id, planned_meal_id="slot-a"),
            current_user=user_b,
        )
    assert swap_exc.value.status_code == 404

    # User B cannot update User A's grocery checklist
    with pytest.raises(HTTPException) as groc_exc:
        update_grocery_list(
            plan_id="plan-a",
            payload=GroceryListUpdateRequest(
                grocery_list=[
                    GroceryItem(
                        category="Kiryana & Daal",
                        item="Daal Chana",
                        qty="1 kg",
                        est_pkr=320,
                        checked=True,
                    )
                ]
            ),
            current_user=user_b,
        )
    assert groc_exc.value.status_code == 404


def test_demo_login_creates_and_seeds_once(fake_supabase):
    first = demo_login()
    assert first.access_token
    assert first.user is not None
    assert len(fake_supabase.tables["meals"]) == 20

    # Calling demo_login again signs into the same demo user without duplicating meals
    second = demo_login()
    assert second.user is not None
    assert second.user.id == first.user.id
    assert len(fake_supabase.tables["meals"]) == 20


def test_demo_login_confirms_preexisting_unconfirmed_demo_user(fake_supabase):
    demo_email = get_settings().demo_email
    # Simulate a pre-existing unconfirmed demo user with a stale password
    fake_supabase.auth.admin.create_user(
        {
            "email": demo_email,
            "password": "OldPassword123!",
            "email_confirm": False,
            "user_metadata": {"display_name": "Old Name"},
        }
    )
    res = demo_login()
    assert res.access_token
    assert res.user is not None
    assert res.user.email == demo_email
    assert len(fake_supabase.tables["meals"]) == 20


def test_demo_login_falls_back_to_signup_when_admin_forbidden(fake_supabase, monkeypatch):
    demo_email = get_settings().demo_email
    assert demo_email.endswith("@gmail.com")

    def forbidden_create_user(_attrs):
        raise Exception("User not allowed")

    def fake_sign_up(payload):
        assert payload["email"] == demo_email
        user_obj = SimpleNamespace(
            id="demo-anon-user",
            email=payload["email"],
            user_metadata=payload.get("options", {}).get("data", {}),
        )
        return SimpleNamespace(
            user=user_obj,
            session=SimpleNamespace(access_token="token-for-demo-anon-user", refresh_token="refresh-demo"),
        )

    monkeypatch.setattr(fake_supabase.auth.admin, "create_user", forbidden_create_user)
    monkeypatch.setattr(fake_supabase.auth, "sign_up", fake_sign_up, raising=False)

    res = demo_login()
    assert res.access_token == "token-for-demo-anon-user"
    assert res.user is not None
    assert res.user.email == demo_email
    assert len(fake_supabase.tables["meals"]) == 20


def test_demo_login_falls_back_to_signed_demo_session_when_confirmation_required(
    fake_supabase, monkeypatch
):
    demo_settings = get_settings()

    def forbidden_create_user(_attrs):
        raise Exception("User not allowed")

    def unconfirmed_sign_up(payload):
        user_obj = SimpleNamespace(
            id="pending-user",
            email=payload["email"],
            user_metadata=payload.get("options", {}).get("data", {}),
        )
        return SimpleNamespace(user=user_obj, session=None)

    monkeypatch.setattr(fake_supabase.auth.admin, "create_user", forbidden_create_user)
    monkeypatch.setattr(fake_supabase.auth, "sign_up", unconfirmed_sign_up, raising=False)

    res = demo_login()
    assert res.access_token
    assert res.refresh_token
    assert res.user is not None
    assert res.user.id == demo_settings.demo_user_id
    assert len(fake_supabase.tables["meals"]) == 20

    # Access token resolves via get_current_user
    resolved = get_current_user(authorization=f"Bearer {res.access_token}")
    assert resolved.id == demo_settings.demo_user_id

    # Refresh token cannot be used as an access token
    with pytest.raises(HTTPException) as exc:
        get_current_user(authorization=f"Bearer {res.refresh_token}")
    assert exc.value.status_code == 401

    # Refresh token issues a fresh session via refresh_session
    refreshed = refresh_session(RefreshRequest(refresh_token=res.refresh_token))
    assert refreshed.access_token
    assert refreshed.user is not None
    assert refreshed.user.id == demo_settings.demo_user_id
