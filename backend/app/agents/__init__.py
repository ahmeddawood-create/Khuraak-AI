from functools import lru_cache
import logging
import time
from typing import Any, Callable, TypeVar
from fastapi import HTTPException
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel, ValidationError
from app.config import get_settings

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)


@lru_cache
def get_genai_client() -> genai.Client:
    settings = get_settings()
    if not settings.gemini_api_key:
        raise HTTPException(
            status_code=503,
            detail="Gemini API key is not configured. Set GEMINI_API_KEY in backend/.env.",
        )
    return genai.Client(api_key=settings.gemini_api_key)


def _is_unavailable_error(err: genai_errors.APIError) -> bool:
    code = getattr(err, "code", None)
    status = str(getattr(err, "status", "") or "").upper()
    return code == 503 or status == "UNAVAILABLE"


def _map_api_error_to_http(err: genai_errors.APIError) -> HTTPException:
    code = getattr(err, "code", None)
    status = str(getattr(err, "status", "") or "").upper()
    message = str(getattr(err, "message", "") or "").strip()

    if _is_unavailable_error(err) or code == 429 or status == "RESOURCE_EXHAUSTED":
        detail = "Gemini AI service is temporarily unavailable. Please try again in a moment."
        if message:
            detail = f"{detail} ({message})"
        return HTTPException(status_code=503, detail=detail)

    detail = "Gemini AI service returned an upstream error. Please try again."
    if message:
        detail = f"{detail} ({message})"
    return HTTPException(status_code=502, detail=detail)


def generate_content_with_retry(
    client: genai.Client,
    *,
    model: str,
    contents: Any,
    config: types.GenerateContentConfig,
    max_retries: int = 3,
    base_delay: float = 1.0,
    sleep_fn: Callable[[float], None] = time.sleep,
):
    """Call Gemini generate_content with exponential backoff on 503 UNAVAILABLE."""
    if getattr(config, "thinking_config", None) is None:
        thinking_config = (
            types.ThinkingConfig(thinking_budget=0)
            if "gemini-2.5" in model.lower()
            else types.ThinkingConfig(thinking_level=types.ThinkingLevel.MINIMAL)
        )
        config = config.model_copy(update={"thinking_config": thinking_config})
    attempts = max(1, max_retries + 1)
    for attempt in range(attempts):
        try:
            return client.models.generate_content(
                model=model,
                contents=contents,
                config=config,
            )
        except genai_errors.APIError as err:
            if _is_unavailable_error(err) and attempt < attempts - 1:
                delay = base_delay * (2 ** attempt)
                logger.warning(
                    "Gemini 503 UNAVAILABLE on attempt %d/%d; retrying in %.1fs",
                    attempt + 1,
                    attempts,
                    delay,
                )
                sleep_fn(delay)
                continue
            raise _map_api_error_to_http(err) from err


def validate_gemini_json(response: Any, schema_cls: type[T]) -> T:
    """Guard against None/empty response.text and validate structured JSON output."""
    text = getattr(response, "text", None) if response is not None else None
    if text is None or not str(text).strip():
        raise HTTPException(
            status_code=502,
            detail="Gemini AI returned an empty response. Please try again.",
        )
    try:
        return schema_cls.model_validate_json(text)
    except (ValidationError, ValueError) as err:
        raise HTTPException(
            status_code=502,
            detail="Gemini AI returned an invalid structured response. Please try again.",
        ) from err
