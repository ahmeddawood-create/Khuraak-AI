from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    supabase_url: str = ""
    supabase_key: str = ""
    frontend_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    demo_user_id: str = "00000000-0000-0000-0000-000000000001"
    demo_email: str = "khuraak.ai.demo@gmail.com"
    demo_password: str = "KhuraakDemo2026!"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.frontend_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
