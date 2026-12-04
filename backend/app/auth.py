import hashlib
import time
from typing import Optional
import jwt
from fastapi import Header, HTTPException, status
from pydantic import BaseModel
from app.config import get_settings
from app.db import get_supabase_client


class AuthenticatedUser(BaseModel):
    id: str
    email: str
    display_name: str


def _get_demo_token_secret() -> str:
    settings = get_settings()
    material = f"{settings.supabase_url}:{settings.supabase_key}:{settings.demo_user_id}:khuraak-demo"
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


def create_demo_tokens(email: str, display_name: str) -> tuple[str, str]:
    """Create signed access and refresh tokens for the shared demo account."""
    settings = get_settings()
    secret = _get_demo_token_secret()
    now = int(time.time())
    base_claims = {
        "sub": settings.demo_user_id,
        "email": email,
        "display_name": display_name,
        "iat": now,
    }
    access_token = jwt.encode(
        {**base_claims, "token_use": "khuraak_demo_access", "exp": now + 86400},
        secret,
        algorithm="HS256",
    )
    refresh_token = jwt.encode(
        {**base_claims, "token_use": "khuraak_demo_refresh", "exp": now + 7 * 86400},
        secret,
        algorithm="HS256",
    )
    return access_token, refresh_token


def verify_demo_token(token: str, expected_use: str = "khuraak_demo_access") -> Optional[AuthenticatedUser]:
    """Verify a backend-signed demo token and return the corresponding AuthenticatedUser."""
    settings = get_settings()
    try:
        payload = jwt.decode(token, _get_demo_token_secret(), algorithms=["HS256"])
    except jwt.PyJWTError:
        return None
    if payload.get("token_use") != expected_use:
        return None
    if str(payload.get("sub", "")) != settings.demo_user_id:
        return None
    return AuthenticatedUser(
        id=settings.demo_user_id,
        email=str(payload.get("email") or settings.demo_email),
        display_name=str(payload.get("display_name") or "Demo Builder"),
    )


def _extract_display_name(user_obj) -> str:
    metadata = getattr(user_obj, "user_metadata", None) or {}
    if isinstance(metadata, dict) and metadata.get("display_name"):
        return str(metadata["display_name"])
    email = getattr(user_obj, "email", "") or ""
    if "@" in email:
        return email.split("@", 1)[0]
    return "Khuraak User"


def get_current_user(authorization: Optional[str] = Header(default=None)) -> AuthenticatedUser:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please log in.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please log in.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    demo_user = verify_demo_token(token, "khuraak_demo_access")
    if demo_user is not None:
        return demo_user

    supabase = get_supabase_client()
    try:
        res = supabase.auth.get_user(token)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session. Please log in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user_obj = getattr(res, "user", None)
    if not user_obj or not getattr(user_obj, "id", None):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session. Please log in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return AuthenticatedUser(
        id=str(user_obj.id),
        email=str(getattr(user_obj, "email", "") or ""),
        display_name=_extract_display_name(user_obj),
    )
