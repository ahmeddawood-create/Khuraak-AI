from typing import Optional
from fastapi import Header, HTTPException, status
from pydantic import BaseModel
from app.db import get_supabase_client


class AuthenticatedUser(BaseModel):
    id: str
    email: str
    display_name: str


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
