"""Email verification: one message with a signed link."""

import logging
from urllib.parse import quote

from app.core.config import get_settings
from app.core.security import EMAIL_VERIFY_HOURS, create_email_verify_token
from app.db.models import Profile
from app.services.email_provider import EmailSendError, get_email_provider

log = logging.getLogger(__name__)


def can_deliver() -> bool:
    """Whether a person could actually get the link: real sending, or a development machine that shows it.
    Otherwise the screens must not ask anyone to verify something they can never receive."""
    return not get_email_provider().simulated or get_settings().environment == "development"


def send_verification(user: Profile) -> str | None:
    """Sends the link. Returns it only in development with simulated email, so the flow can be tried."""
    settings = get_settings()
    token = create_email_verify_token(str(user.id), user.email)
    link = f"{settings.frontend_url.rstrip('/')}/verify-email?token={quote(token)}"
    provider = get_email_provider()
    try:
        provider.send(
            to=user.email,
            subject="Confirm your email for Nexora AI",
            body=f"Hi {user.full_name},\n\nConfirm this is your email address. The link works for "
            f"{EMAIL_VERIFY_HOURS} hours:\n\n{link}\n\nIf you did not create an account, ignore this email.",
            from_name="Nexora AI",
        )
    except EmailSendError:
        log.error("Could not send a verification email")
        raise
    return link if settings.environment == "development" and provider.simulated else None
