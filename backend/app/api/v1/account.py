"""Settings: your own profile and password, and the organization's name."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context, log_activity, require_role
from app.core.security import hash_password, verify_password
from app.db.models import Organization
from app.db.session import get_db
from app.schemas.account import OrganizationUpdate, PasswordChange, ProfileUpdate
from app.schemas.auth import MeResponse
from app.services.branding import MAX_LOGO_BYTES, LogoError, clean_logo, organization_out

router = APIRouter(prefix="/account", tags=["account"])


def _me(ctx: AuthContext, org: Organization) -> MeResponse:
    return MeResponse(
        id=ctx.user.id,
        email=ctx.user.email,
        full_name=ctx.user.full_name,
        role=ctx.role,
        organization=organization_out(org),
    )


@router.patch("/profile", response_model=MeResponse)
def update_profile(
    body: ProfileUpdate, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> MeResponse:
    ctx.user.full_name = body.full_name
    log_activity(db, ctx, entity_type="member", entity_id=ctx.user.id, action="profile.updated")
    db.commit()
    return _me(ctx, db.get(Organization, ctx.organization_id))


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    body: PasswordChange, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> None:
    if not verify_password(body.current_password, ctx.user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is incorrect")
    ctx.user.password_hash = hash_password(body.new_password)
    log_activity(db, ctx, entity_type="member", entity_id=ctx.user.id, action="password.changed")
    db.commit()


@router.patch("/organization", response_model=MeResponse)
def update_organization(
    body: OrganizationUpdate, ctx: AuthContext = Depends(require_role("admin")), db: Session = Depends(get_db)
) -> MeResponse:
    org = db.get(Organization, ctx.organization_id)
    changed: dict = {}
    if body.name is not None and body.name != org.name:
        org.name = body.name
        changed["name"] = True
    if body.brand_color is not None:
        org.brand_color = body.brand_color.lower() or None
        changed["brand_color"] = True
    if changed:
        log_activity(
            db, ctx, entity_type="organization", entity_id=org.id, action="organization.updated", details=changed
        )
    db.commit()
    return _me(ctx, org)


@router.get("/organization/logo")
def get_logo(ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> Response:
    """The signed-in person's own company logo (never another company's: the organization comes from the
    membership, not from the request)."""
    org = db.get(Organization, ctx.organization_id)
    if org.logo_data is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No logo")
    return Response(
        org.logo_data,
        media_type="image/png",
        headers={"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"},
    )


@router.put("/organization/logo", response_model=MeResponse)
async def upload_logo(
    file: UploadFile = File(...),
    ctx: AuthContext = Depends(require_role("admin")),
    db: Session = Depends(get_db),
) -> MeResponse:
    raw = await file.read(MAX_LOGO_BYTES + 1)  # never read more than the limit plus one byte
    try:
        png = clean_logo(raw)
    except LogoError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    org = db.get(Organization, ctx.organization_id)
    org.logo_data = png
    org.logo_updated_at = datetime.now(timezone.utc)
    log_activity(db, ctx, entity_type="organization", entity_id=org.id, action="organization.logo_changed")
    db.commit()
    return _me(ctx, org)


@router.delete("/organization/logo", response_model=MeResponse)
def remove_logo(ctx: AuthContext = Depends(require_role("admin")), db: Session = Depends(get_db)) -> MeResponse:
    org = db.get(Organization, ctx.organization_id)
    org.logo_data = None
    org.logo_updated_at = None
    log_activity(db, ctx, entity_type="organization", entity_id=org.id, action="organization.logo_removed")
    db.commit()
    return _me(ctx, org)