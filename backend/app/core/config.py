from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict

_DEV_SECRET = "dev-insecure-secret-change-me-0123456789"


class Settings(BaseSettings):
    """All configuration comes from environment variables (see .env.example)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "Nexora AI"
    app_version: str = "1.0.0-rc1"
    environment: str = "development"

    # Postgres connection string (Supabase in production, local SQLite fallback for dev/tests).
    database_url: str = "sqlite:///./nexora_dev.db"

    # Comma-separated list of origins allowed to call the API from a browser.
    cors_origins: str = "http://localhost:5173"

    # Used to sign login tokens. MUST be a long random value in production.
    secret_key: str = _DEV_SECRET
    access_token_expire_minutes: int = 60 * 8

    # ---- Knowledge base (Phase 4) ----
    # "fastembed" = the real all-MiniLM-L6-v2 model (downloads ~90MB on first use).
    # "hash" = a fast fake embedder for offline development only; its search quality is poor.
    embedding_provider: str = "fastembed"
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"

    # all-MiniLM-L6-v2 only reads the first 256 tokens, so ~250-token chunks use all of
    # the model's capacity. Overlap keeps sentences that straddle a boundary findable.
    chunk_tokens: int = 250
    chunk_overlap_tokens: int = 50

    max_upload_bytes: int = 5 * 1024 * 1024  # 5 MB
    max_pdf_pages: int = 300
    max_extracted_chars: int = 2_000_000
    max_chunks_per_document: int = 2000
    max_documents_per_org: int = 50  # keeps a free-tier database from filling up

    # ---- OCR for scanned PDFs (optional: needs the tesseract and pdftoppm programs installed) ----
    ocr_enabled: bool = True
    ocr_max_pages: int = 30  # scanned pages read per document; OCR is slow on a free-tier CPU
    ocr_dpi: int = 200
    ocr_page_timeout_seconds: int = 60
    ocr_total_timeout_seconds: int = 240

    # ---- Adding a document from a web address ----
    url_fetch_timeout_seconds: int = 15
    url_fetch_max_redirects: int = 3

    # ---- Lead import ----
    max_import_bytes: int = 2 * 1024 * 1024  # 2 MB per CSV/Excel file
    max_import_rows: int = 1000  # leads per import; split bigger files
    max_leads_per_org: int = 20000  # keeps a free-tier database from filling up

    # ---- Security and reliability (Phase 10) ----
    rate_limit_enabled: bool = True
    write_limit_per_minute: int = 240  # one signed-in person (or address) may change data this often; a ceiling, not a target
    # Set TRUST_PROXY_HEADERS=true behind a proxy that sets X-Forwarded-For (Render does), so rate limits
    # count real client addresses. Leave false when the API is reachable directly.
    trust_proxy_headers: bool = False
    frontend_url: str = "http://localhost:5173"  # used in password-reset links
    password_reset_minutes: int = 30
    stuck_run_minutes: int = 10  # a run still "running" after this long is marked failed (retryable)

    # ---- Email (Phase 8) ----
    # "mock" (default) only records that an email WOULD have been sent. Real sending needs BOTH
    # EMAIL_PROVIDER=smtp and EMAIL_REAL_SENDING_ENABLED=true (an explicit, deliberate switch).
    email_provider: str = "mock"
    email_real_sending_enabled: bool = False
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_from_address: str | None = None

    # ---- Analytics questions (Phase 7) ----
    # Optional: a SEPARATE read-only database login for analytics (see backend/scripts/readonly_role.sql).
    analytics_database_url: str | None = None
    analytics_timeout_ms: int = 5000
    analytics_max_groups: int = 500

    # ---- Answers with citations (Phase 5) ----
    # "groq" calls the Groq API (free tier, needs GROQ_API_KEY). Without a key the ask endpoint
    # answers 503 "not configured" and everything else keeps working.
    llm_provider: str = "groq"
    groq_api_key: str | None = None
    # Groq retires models regularly (llama-3.3-70b-versatile was shut down on 2026-08-16).
    # If answers start failing with "model not found", check console.groq.com/docs/deprecations
    # and set GROQ_MODEL in .env, no code change needed.
    groq_model: str = "openai/gpt-oss-120b"
    # gpt-oss models "think" before answering, and thinking counts toward the token limit.
    # "low" keeps it quick and leaves room for the answer. Only sent to gpt-oss models.
    groq_reasoning_effort: str = "low"
    groq_base_url: str = "https://api.groq.com/openai/v1"
    llm_timeout_seconds: float = 30.0
    llm_max_output_tokens: int = 1500

    rag_top_k: int = 5
    # Passages less similar than this to the question are never shown to the model. If nothing
    # passes, we answer "not enough information" without calling the LLM at all.
    # Calibrated for all-MiniLM-L6-v2; tune with real documents (see docs in README).
    rag_min_score: float = 0.25
    rag_max_context_chars: int = 9000
    # Set RAG_DEBUG=true to log the start of answers that were rejected for lacking citations.
    # Leave off in production: that text can include document content.
    rag_debug: bool = False

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if settings.environment == "production" and settings.secret_key == _DEV_SECRET:
        raise RuntimeError("SECRET_KEY must be set to a strong random value in production")
    return settings