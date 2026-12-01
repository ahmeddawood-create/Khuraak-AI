from functools import lru_cache
from fastapi import HTTPException
from google import genai
from app.config import get_settings


@lru_cache
def get_genai_client() -> genai.Client:
    settings = get_settings()
    if not settings.gemini_api_key:
        raise HTTPException(
            status_code=503,
            detail="Gemini API key is not configured. Set GEMINI_API_KEY in backend/.env.",
        )
    return genai.Client(api_key=settings.gemini_api_key)
