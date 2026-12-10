"""Company logo and brand colour: validate uploads and turn them into safe, small images.

Why re-encode: a logo is shown to every teammate, so an uploaded file is never stored or served as-is. We
decode it with Pillow, reject anything that is not PNG/JPEG/WebP (SVG is refused on purpose: it can carry
scripts), cap the pixel count (decompression bombs), and write a fresh, metadata-free PNG no bigger than 256 px.
"""

import io
import re

from PIL import Image, UnidentifiedImageError

from app.db.models import Organization
from app.schemas.auth import OrganizationOut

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
    )