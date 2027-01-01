"""Company logo and brand colour: validate uploads and turn them into safe, small images.

Why re-encode: a logo is shown to every teammate, so an uploaded file is never stored or served as-is. We
decode it with Pillow, reject anything that is not PNG/JPEG/WebP (SVG is refused on purpose: it can carry
scripts), cap the pixel count (decompression bombs), and write a fresh, metadata-free PNG no bigger than 256 px.
"""

import io
import re

from PIL import Image, UnidentifiedImageError

from app.services import verification
from app.db.models import Organization
from app.api.deps import AuthContext
from app.core.permissions import ALL
from app.schemas.auth import MeResponse, OrganizationOut, SupportInfo

MAX_LOGO_BYTES = 1024 * 1024  # 1 MB upload
MAX_LOGO_PIXELS = 4000 * 4000
LOGO_SIZE = 256
ALLOWED_FORMATS = {"PNG", "JPEG", "WEBP"}
COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


class LogoError(ValueError):
    """The upload can't be used; the message is safe to show to the person."""


def clean_logo(raw: bytes) -> bytes:
    if not raw:
        raise LogoError("The file is empty.")
    if len(raw) > MAX_LOGO_BYTES:
        raise LogoError("The logo must be 1 MB or smaller.")
    Image.MAX_IMAGE_PIXELS = MAX_LOGO_PIXELS
    try:
        with Image.open(io.BytesIO(raw)) as probe:
            if probe.format not in ALLOWED_FORMATS:
                raise LogoError("Use a PNG, JPG or WebP image.")
            if probe.width * probe.height > MAX_LOGO_PIXELS:
                raise LogoError("That image is too large. Use one under 4000 x 4000 pixels.")
            img = probe.convert("RGBA")
    except LogoError:
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, ValueError):
        raise LogoError("That file isn't a readable PNG, JPG or WebP image.")
    img.thumbnail((LOGO_SIZE, LOGO_SIZE))
    out = io.BytesIO()
    img.save(out, format="PNG", optimize=True)  # a fresh file: no EXIF, no embedded extras
    return out.getvalue()


def organization_out(org: Organization) -> OrganizationOut:
    return OrganizationOut(
        id=org.id,
        name=org.name,
        brand_color=org.brand_color,
        logo_version=int(org.logo_updated_at.timestamp()) if org.logo_updated_at else None,
        status=org.status,
    )


def _support_info(ctx: AuthContext) -> SupportInfo | None:
    s = ctx.support_session
    if s is None:
        return None
    return SupportInfo(session_id=s.id, expires_at=s.expires_at, reason=s.reason, operator_name=ctx.user.full_name)


def me_response(ctx: AuthContext, org: Organization) -> MeResponse:
    """Who the signed-in person is, what they may do, and their company's branding."""
    perms = ALL if ctx.role == "owner" else ctx.permissions
    return MeResponse(
        id=ctx.user.id,
        email=ctx.user.email,
        full_name=ctx.user.full_name,
        role=ctx.role,
        role_label=ctx.role_label,
        permissions=sorted(perms),
        lead_scope=ctx.lead_scope,
        is_platform_admin=bool(ctx.user.is_platform_admin),
        support=_support_info(ctx),
        email_verified=ctx.user.email_verified_at is not None,
        email_verification_available=ctx.support_session is None and verification.can_deliver(),
        organization=organization_out(org),
    )