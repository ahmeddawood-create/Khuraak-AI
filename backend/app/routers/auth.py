from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from app.auth import AuthenticatedUser, _extract_display_name, get_current_user
from app.db import get_supabase_client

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


@router.get("/me")
def get_me(current_user: AuthenticatedUser = Depends(get_current_user)):
    return {"user": current_user}


@router.post("/logout")
def logout():
    return {"logged_out": True}
