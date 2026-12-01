from functools import lru_cache
from fastapi import HTTPException
from supabase import Client, create_client
from app.config import get_settings


@lru_cache
def get_supabase_client() -> Client:
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_key:
        raise HTTPException(
            status_code=503,
            detail="Supabase is not configured. Set SUPABASE_URL and SUPABASE_KEY in backend/.env.",
        )
    return create_client(settings.supabase_url, settings.supabase_key)
