from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from app.auth import (
    AuthenticatedUser,
    _extract_display_name,
    create_demo_tokens,
    get_current_user,
    verify_demo_token,
)
from app.config import get_settings
from app.db import get_supabase_client
from app.routers.demo import seed_demo_meals_for_user

router = APIRouter(prefix="/api/auth", tags=["auth"])


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=6, max_length=128)
    display_name: str = Field(..., min_length=1, max_length=80)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(..., min_length=1)


class AuthResponse(BaseModel):
    access_token: Optional[str] = None
    refresh_token: Optional[str] = None
    user: Optional[AuthenticatedUser] = None
    requires_email_confirmation: bool = False
    message: Optional[str] = None


def _normalize_email(raw_email: str) -> str:
    email = raw_email.strip().lower()
    if "@" not in email or "." not in email.split("@", 1)[-1]:
        raise HTTPException(status_code=422, detail="Please enter a valid email address.")
    return email


def _ensure_profile_exists(supabase, user_id: str, display_name: str) -> None:
    existing = supabase.table("profiles").select("id").eq("id", user_id).limit(1).execute()
    if not existing.data:
        supabase.table("profiles").insert(
            {"id": user_id, "display_name": display_name}
        ).execute()


def _is_already_registered_error(err: Exception) -> bool:
    msg = str(err).lower()
    return "already" in msg and ("registered" in msg or "exists" in msg)


def _is_admin_forbidden_error(err: Exception) -> bool:
    msg = str(err).lower()
    return (
        "not allowed" in msg
        or "forbidden" in msg
        or "unauthorized" in msg
        or "invalid jwt" in msg
        or "service_role" in msg
        or "403" in msg
        or "401" in msg
    )


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest):
    email = _normalize_email(payload.email)
    display_name = payload.display_name.strip()
    if not display_name:
        raise HTTPException(status_code=422, detail="Display name is required.")

    supabase = get_supabase_client()
    created_via_admin = False
    user_obj = None
    session_obj = None

    try:
        admin_res = supabase.auth.admin.create_user(
            {
                "email": email,
                "password": payload.password,
                "email_confirm": True,
                "user_metadata": {"display_name": display_name},
            }
        )
        user_obj = getattr(admin_res, "user", None)
        created_via_admin = user_obj is not None
    except Exception as admin_err:
        if _is_already_registered_error(admin_err):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this email already exists.",
            )
        if not _is_admin_forbidden_error(admin_err):
            raise HTTPException(status_code=400, detail=f"Registration failed: {admin_err}")

    if created_via_admin and user_obj is not None:
        try:
            login_res = supabase.auth.sign_in_with_password(
                {"email": email, "password": payload.password}
            )
            session_obj = getattr(login_res, "session", None)
            user_obj = getattr(login_res, "user", None) or user_obj
        except Exception as sign_in_err:
            raise HTTPException(status_code=400, detail=f"Account created, but login failed: {sign_in_err}")
    else:
        try:
            sign_up_res = supabase.auth.sign_up(
                {
                    "email": email,
                    "password": payload.password,
                    "options": {"data": {"display_name": display_name}},
                }
            )
            user_obj = getattr(sign_up_res, "user", None)
            session_obj = getattr(sign_up_res, "session", None)
            # Supabase returns user with empty identities when email already exists and confirmation is on
            identities = getattr(user_obj, "identities", None)
            if user_obj is not None and identities is not None and len(identities) == 0:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="An account with this email already exists.",
                )
        except HTTPException:
            raise
        except Exception as sign_up_err:
            if _is_already_registered_error(sign_up_err):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="An account with this email already exists.",
                )
            raise HTTPException(status_code=400, detail=f"Registration failed: {sign_up_err}")

    if not user_obj or not getattr(user_obj, "id", None):
        raise HTTPException(status_code=400, detail="Could not create user account.")

    user_id = str(user_obj.id)
    _ensure_profile_exists(supabase, user_id, display_name)

    auth_user = AuthenticatedUser(
        id=user_id,
        email=str(getattr(user_obj, "email", email) or email),
        display_name=display_name,
    )

    if session_obj and getattr(session_obj, "access_token", None):
        return AuthResponse(
            access_token=session_obj.access_token,
            refresh_token=getattr(session_obj, "refresh_token", None),
            user=auth_user,
            requires_email_confirmation=False,
        )

    return AuthResponse(
        user=auth_user,
        requires_email_confirmation=True,
        message="Account created! Please check your email to confirm your address before logging in.",
    )


@router.post("/login", response_model=AuthResponse)
def login(payload: LoginRequest):
    email = _normalize_email(payload.email)
    supabase = get_supabase_client()
    try:
        res = supabase.auth.sign_in_with_password(
            {"email": email, "password": payload.password}
        )
    except Exception as err:
        msg = str(err).lower()
        if "confirm" in msg:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Please confirm your email address before logging in.",
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    user_obj = getattr(res, "user", None)
    session_obj = getattr(res, "session", None)
    if not user_obj or not session_obj or not getattr(session_obj, "access_token", None):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    user_id = str(user_obj.id)
    display_name = _extract_display_name(user_obj)
    _ensure_profile_exists(supabase, user_id, display_name)

    return AuthResponse(
        access_token=session_obj.access_token,
        refresh_token=getattr(session_obj, "refresh_token", None),
        user=AuthenticatedUser(
            id=user_id,
            email=str(getattr(user_obj, "email", email) or email),
            display_name=display_name,
        ),
        requires_email_confirmation=False,
    )


@router.post("/refresh", response_model=AuthResponse)
def refresh_session(payload: RefreshRequest):
    demo_user = verify_demo_token(payload.refresh_token, "khuraak_demo_refresh")
    if demo_user is not None:
        access_token, refresh_token = create_demo_tokens(demo_user.email, demo_user.display_name)
        return AuthResponse(
            access_token=access_token,
            refresh_token=refresh_token,
            user=demo_user,
            requires_email_confirmation=False,
        )

    supabase = get_supabase_client()
    try:
        res = supabase.auth.refresh_session(payload.refresh_token)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please log in again.",
        )

    user_obj = getattr(res, "user", None)
    session_obj = getattr(res, "session", None)
    if not user_obj or not session_obj or not getattr(session_obj, "access_token", None):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please log in again.",
        )

    return AuthResponse(
        access_token=session_obj.access_token,
        refresh_token=getattr(session_obj, "refresh_token", None),
        user=AuthenticatedUser(
            id=str(user_obj.id),
            email=str(getattr(user_obj, "email", "") or ""),
            display_name=_extract_display_name(user_obj),
        ),
    )


def _confirm_existing_demo_user(supabase, email: str, password: str, display_name: str):
    """Find an existing unconfirmed/stale demo user via Admin API and confirm + sync password."""
    admin = getattr(supabase.auth, "admin", None)
    if not admin or not hasattr(admin, "list_users") or not hasattr(admin, "update_user_by_id"):
        return None
    for page in range(1, 6):
        users = admin.list_users(page=page, per_page=100) or []
        for u in users:
            if str(getattr(u, "email", "") or "").strip().lower() == email:
                res = admin.update_user_by_id(
                    str(u.id),
                    {
                        "email_confirm": True,
                        "password": password,
                        "user_metadata": {"display_name": display_name},
                    },
                )
                return getattr(res, "user", None) or u
        if len(users) < 100:
            break
    return None


@router.post("/demo", response_model=AuthResponse)
def demo_login():
    """Sign into a shared demo account (creating & seeding it if needed) for 1-click evaluation."""
    settings = get_settings()
    supabase = get_supabase_client()
    email = settings.demo_email.strip().lower()
    password = settings.demo_password
    display_name = "Demo Builder"

    user_obj = None
    session_obj = None

    try:
        login_res = supabase.auth.sign_in_with_password({"email": email, "password": password})
        user_obj = getattr(login_res, "user", None)
        session_obj = getattr(login_res, "session", None)
    except Exception:
        pass

    if not user_obj or not session_obj or not getattr(session_obj, "access_token", None):
        try:
            admin_res = supabase.auth.admin.create_user(
                {
                    "email": email,
                    "password": password,
                    "email_confirm": True,
                    "user_metadata": {"display_name": display_name},
                }
            )
            user_obj = getattr(admin_res, "user", None)
            if user_obj is not None:
                login_res = supabase.auth.sign_in_with_password(
                    {"email": email, "password": password}
                )
                user_obj = getattr(login_res, "user", None) or user_obj
                session_obj = getattr(login_res, "session", None)
        except Exception as admin_err:
            if _is_already_registered_error(admin_err):
                try:
                    confirmed_user = _confirm_existing_demo_user(
                        supabase, email, password, display_name
                    )
                    if confirmed_user is not None:
                        login_res = supabase.auth.sign_in_with_password(
                            {"email": email, "password": password}
                        )
                        user_obj = getattr(login_res, "user", None) or confirmed_user
                        session_obj = getattr(login_res, "session", None)
                except Exception as confirm_err:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Demo login failed while confirming existing demo user: {confirm_err}",
                    )
            elif not _is_admin_forbidden_error(admin_err):
                raise HTTPException(status_code=400, detail=f"Demo login failed: {admin_err}")

            if not session_obj or not getattr(session_obj, "access_token", None):
                try:
                    sign_up_res = supabase.auth.sign_up(
                        {
                            "email": email,
                            "password": password,
                            "options": {"data": {"display_name": display_name}},
                        }
                    )
                    user_obj = getattr(sign_up_res, "user", None)
                    session_obj = getattr(sign_up_res, "session", None)
                except Exception:
                    user_obj = None
                    session_obj = None

    if user_obj and session_obj and getattr(session_obj, "access_token", None):
        user_id = str(user_obj.id)
        resolved_name = _extract_display_name(user_obj)
        access_token = session_obj.access_token
        refresh_token = getattr(session_obj, "refresh_token", None)
        resolved_email = str(getattr(user_obj, "email", email) or email)
    else:
        user_id = settings.demo_user_id
        resolved_name = display_name
        resolved_email = email
        access_token, refresh_token = create_demo_tokens(resolved_email, resolved_name)

    _ensure_profile_exists(supabase, user_id, resolved_name)

    existing_meals = (
        supabase.table("meals").select("id").eq("user_id", user_id).limit(1).execute()
    )
    if not existing_meals.data:
        seed_demo_meals_for_user(supabase, user_id, resolved_name)

    return AuthResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        user=AuthenticatedUser(
            id=user_id,
            email=resolved_email,
            display_name=resolved_name,
        ),
        requires_email_confirmation=False,
    )


@router.get("/me")
def get_me(current_user: AuthenticatedUser = Depends(get_current_user)):
    return {"user": current_user}


@router.post("/logout")
def logout():
    return {"logged_out": True}
