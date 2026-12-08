"""Environment-backed configuration for the API service."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

SERVICE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = Path(__file__).resolve().parents[3]


def _strip_optional_quotes(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
        return value[1:-1]
    return value


def _load_env_file(path: Path) -> None:
    if not path.exists():
        return

    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if not key:
            continue
        os.environ.setdefault(key, _strip_optional_quotes(value))


def load_env_files() -> None:
    for path in (
        SERVICE_ROOT / ".env.local",
        SERVICE_ROOT / ".env",
        REPO_ROOT / ".env.local",
        REPO_ROOT / ".env",
    ):
        _load_env_file(path)


def _env_flag(name: str, default: bool = False) -> bool:
    raw_value = os.getenv(name)
    if raw_value is None:
        return default
    return raw_value.strip().lower() in {"1", "true", "yes", "on"}


def _env_count(name: str, default: int) -> int:
    raw_value = (os.getenv(name) or "").strip()
    if not raw_value:
        return default
    if not raw_value.isdigit():
        raise ValueError(f"{name} must be a whole number of 0 or more.")
    return int(raw_value)


@dataclass(frozen=True)
class Settings:
    database_url: str | None
    supabase_url: str | None
    supabase_anon_key: str | None
    supabase_service_role_key: str | None
    cors_origins_raw: str | None
    auth_required: bool
    supabase_jwt_secret: str | None
    supabase_jwt_audience: str
    auth_allowed_email_domains_raw: str | None
    auth_allowed_emails_raw: str | None
    # Mosaic's query service, read only by the screening loader's --mosaic-release. Never the browser's.
    mosaic_api_url: str | None = None
    mosaic_api_key: str | None = field(default=None, repr=False)
    # POST /api/v1/submissions. Off until an operator turns it on, and the two caps the database counts.
    submissions_enabled: bool = False
    submissions_max_per_email_per_hour: int = 20
    submissions_max_per_day: int = 300

    @classmethod
    def from_env(cls) -> Settings:
        load_env_files()
        return cls(
            database_url=os.getenv("DATABASE_URL"),
            supabase_url=os.getenv("SUPABASE_URL"),
            supabase_anon_key=os.getenv("SUPABASE_ANON_KEY"),
            supabase_service_role_key=os.getenv("SUPABASE_SERVICE_ROLE_KEY"),
            cors_origins_raw=os.getenv(
                "CORS_ORIGINS",
                "http://localhost:3000,http://127.0.0.1:3000",
            ),
            auth_required=_env_flag("AUTH_REQUIRED"),
            supabase_jwt_secret=os.getenv("SUPABASE_JWT_SECRET"),
            supabase_jwt_audience=os.getenv("SUPABASE_JWT_AUDIENCE", "authenticated"),
            auth_allowed_email_domains_raw=os.getenv("AUTH_ALLOWED_EMAIL_DOMAINS"),
            auth_allowed_emails_raw=os.getenv("AUTH_ALLOWED_EMAILS"),
            mosaic_api_url=os.getenv("MOSAIC_API_URL"),
            mosaic_api_key=os.getenv("MOSAIC_API_KEY"),
            submissions_enabled=_env_flag("SUBMISSIONS_ENABLED"),
            submissions_max_per_email_per_hour=_env_count("SUBMISSIONS_MAX_PER_EMAIL_PER_HOUR", 20),
            submissions_max_per_day=_env_count("SUBMISSIONS_MAX_PER_DAY", 300),
        )

    def validate_database(self) -> None:
        if not self.database_url:
            raise ValueError("DATABASE_URL is required for FastAPI to access Supabase Postgres.")

    def validate_auth(self) -> None:
        """Refuse a sign-in setup that would let any signed-in account through, or check tokens against nothing."""
        if not self.auth_required:
            return
        if not self.supabase_url:
            raise ValueError(
                "SUPABASE_URL is required when AUTH_REQUIRED=true; tokens are checked against it."
            )
        if not self._allowed_emails and not self._allowed_domains:
            raise ValueError(
                "AUTH_REQUIRED=true needs AUTH_ALLOWED_EMAILS or AUTH_ALLOWED_EMAIL_DOMAINS; "
                "without either, any signed-in Supabase account would be let in."
            )

    @property
    def cors_origins(self) -> list[str]:
        if not self.cors_origins_raw:
            return []
        return [origin.strip() for origin in self.cors_origins_raw.split(",") if origin.strip()]

    @property
    def supabase_jwt_issuer(self) -> str | None:
        return f"{self.supabase_url.rstrip('/')}/auth/v1" if self.supabase_url else None

    @property
    def supabase_jwks_url(self) -> str | None:
        return f"{self.supabase_jwt_issuer}/.well-known/jwks.json" if self.supabase_jwt_issuer else None

    @property
    def _allowed_emails(self) -> set[str]:
        return {
            item.strip().lower() for item in (self.auth_allowed_emails_raw or "").split(",") if item.strip()
        }

    @property
    def _allowed_domains(self) -> set[str]:
        return {
            item.strip().lower()
            for item in (self.auth_allowed_email_domains_raw or "").split(",")
            if item.strip()
        }

    def is_allowed_email(self, email: str | None) -> bool:
        """Only an email the allowlist names, or one at a domain it names. An empty allowlist lets no one in."""
        normalized = (email or "").strip().lower()
        if not normalized:
            return False
        domain = normalized.rsplit("@", 1)[-1] if "@" in normalized else ""
        return normalized in self._allowed_emails or domain in self._allowed_domains


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings.from_env()
