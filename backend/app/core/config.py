from functools import lru_cache
from typing import Literal
from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore", populate_by_name=True)

    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    supabase_documents_bucket: str = "documents"
    supabase_health_bucket: str = "documents"
    supabase_food_bucket: str = "food-logs"

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    groq_api_key: str = ""
    groq_model: str = ""
    groq_extraction_enabled: bool = False
    health_gemini_mode: Literal["disabled", "synthetic", "paid"] = Field(
        "disabled", validation_alias=AliasChoices("HEALTH_GEMINI_MODE", "DOCUMENT_GEMINI_MODE"),
    )
    health_gemini_synthetic_sha256: str = Field(
        "", validation_alias=AliasChoices("HEALTH_GEMINI_SYNTHETIC_SHA256", "DOCUMENT_GEMINI_SYNTHETIC_SHA256"),
    )

    max_upload_bytes: int = 10 * 1024 * 1024  # 10 MB
    cors_origins: str = "*"

    @property
    def cors_origin_list(self) -> list[str]:
        if self.cors_origins.strip() == "*":
            return ["*"]
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
