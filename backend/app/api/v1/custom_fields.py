"""Custom lead fields. Everyone signed in can read the definitions (the lead form needs them); only people who may
change company settings can add, rename, reorder or remove them."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context, log_activity, require_permission
from app.db.models import CustomField
from app.db.session import get_db
from app.schemas.custom_field import CustomFieldCreate, CustomFieldOrder, CustomFieldOut, CustomFieldUpdate
from app.services.custom_fields import MAX_FIELDS, fields_for, make_key

router = APIRouter(prefix="/custom-fields", tags=["custom-fields"])


def _get(db: Session, ctx: AuthContext, field_id: uuid.UUID) -> CustomField:
    f = db.scalar(select(CustomField).where(CustomField.id == field_id, CustomField.organization_id == ctx.organization_id))
    if f is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Field not found")
    return f


def _need_options(field_type: str, options: list[str] | None) -> None:
    if field_type == "select" and not options:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A choice field needs at least one choice")


@router.get("", response_model=list[CustomFieldOut])
def list_fields(ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)):
    return fields_for(db, ctx.organization_id)


@router.post("", response_model=CustomFieldOut, status_code=status.HTTP_201_CREATED)
def create_field(
    body: CustomFieldCreate,
    ctx: AuthContext = Depends(require_permission("settings.manage")),
    db: Session = Depends(get_db),
):
    existing = fields_for(db, ctx.organization_id)
    if len(existing) >= MAX_FIELDS:
        raise HTTPException(status.HTTP_409_CONFLICT, f"A company can have at most {MAX_FIELDS} custom fields")
    if body.field_type != "select":
        body.options = None
    _need_options(body.field_type, body.options)
    f = CustomField(
        organization_id=ctx.organization_id,
        key=make_key(body.label, {x.key for x in existing}),
        label=body.label,
        field_type=body.field_type,
        options=body.options,
        position=len(existing),
    )
    db.add(f)
    db.flush()
    log_activity(db, ctx, entity_type="custom_field", entity_id=f.id, action="custom_field.created", details={"label": f.label})
    db.commit()
    db.refresh(f)
    return f


@router.put("/order", response_model=list[CustomFieldOut])
def reorder(
    body: CustomFieldOrder,
    ctx: AuthContext = Depends(require_permission("settings.manage")),
    db: Session = Depends(get_db),
):
    current = {f.id: f for f in fields_for(db, ctx.organization_id)}
    if set(body.ids) != set(current) or len(body.ids) != len(current):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Send every field exactly once")
    for pos, fid in enumerate(body.ids):
        current[fid].position = pos
    db.commit()
    return fields_for(db, ctx.organization_id)


@router.patch("/{field_id}", response_model=CustomFieldOut)
def update_field(
    field_id: uuid.UUID,
    body: CustomFieldUpdate,
    ctx: AuthContext = Depends(require_permission("settings.manage")),
    db: Session = Depends(get_db),
):
    f = _get(db, ctx, field_id)
    changes = body.model_dump(exclude_unset=True)
    if "options" in changes:
        if f.field_type != "select":
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Only choice fields have choices")
        _need_options(f.field_type, changes["options"])
    for k, v in changes.items():
        setattr(f, k, v)
    log_activity(db, ctx, entity_type="custom_field", entity_id=f.id, action="custom_field.updated", details={"label": f.label})
    db.commit()
    db.refresh(f)
    return f


@router.delete("/{field_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_field(
    field_id: uuid.UUID,
    ctx: AuthContext = Depends(require_permission("settings.manage")),
    db: Session = Depends(get_db),
):
    """Removes the field. Values already typed into leads are no longer shown or accepted."""
    f = _get(db, ctx, field_id)
    label = f.label
    db.delete(f)
    log_activity(db, ctx, entity_type="custom_field", entity_id=field_id, action="custom_field.deleted", details={"label": label})
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)