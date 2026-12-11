"""Import leads from a CSV or Excel file: preview first, then import. Managers and above only."""

import json
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, require_permission
from app.core.config import get_settings
from app.core.ratelimit import rate_limit
from app.db.session import get_db
from app.schemas.lead_import import ImportPreview, ImportResult
from app.services import lead_import as svc

router = APIRouter(prefix="/leads/import", tags=["lead import"], dependencies=[Depends(rate_limit("lead_import", 20))])


def _load(file: UploadFile, mapping_json: str):
    limit = get_settings().max_import_bytes
    content = file.file.read(limit + 1)
    if len(content) > limit:
        raise HTTPException(413, f"The file is larger than {limit // (1024 * 1024)} MB.")
    try:
        headers, rows = svc.read_table(file.filename or "", content)
        raw = json.loads(mapping_json) if mapping_json.strip() else None
        if raw is not None and not isinstance(raw, dict):
            raise svc.ImportFileError("The column mapping is not valid.")
        return headers, rows, svc.clean_mapping(raw, headers)
    except json.JSONDecodeError:
        raise HTTPException(422, "The column mapping is not valid.") from None
    except svc.ImportFileError as e:
        raise HTTPException(422, str(e)) from None


@router.get("/template.csv")
def template(_: AuthContext = Depends(require_permission("leads.import"))) -> Response:
    return Response(
        "﻿" + svc.TEMPLATE_CSV,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="nexora-leads-template.csv"'},
    )


@router.post("/preview", response_model=ImportPreview)
def preview(
    file: UploadFile = File(...),
    mapping: str = Form(""),
    ctx: AuthContext = Depends(require_permission("leads.import")),
    db: Session = Depends(get_db),
) -> ImportPreview:
    """Reads the file and shows what an import would do. Nothing is saved."""
    headers, rows, mp = _load(file, mapping)
    results = svc.analyze(db, ctx, rows, mp)
    count = lambda s: sum(1 for r in results if r.status == s)  # noqa: E731
    note = None if mp["name"] else "Choose which column holds the lead’s name. It is the only required one."
    return ImportPreview(
        filename=file.filename or "",
        headers=headers,
        mapping=mp,
        total_rows=len(results),
        ok=count("ok"),
        errors=count("error"),
        duplicates=count("duplicate"),
        rows=[svc.to_out(r) for r in results[:25]],
        problems=[svc.to_out(r) for r in results if r.status != "ok"][:50],
        can_import=bool(mp["name"]) and (count("ok") + count("duplicate")) > 0,
        note=note,
    )


@router.post("", response_model=ImportResult, status_code=status.HTTP_201_CREATED)
def import_leads(
    file: UploadFile = File(...),
    mapping: str = Form(""),
    on_duplicate: Literal["skip", "import"] = Form("skip"),
    ctx: AuthContext = Depends(require_permission("leads.import")),
    db: Session = Depends(get_db),
) -> ImportResult:
    """Imports the valid rows. The file is read and checked again here, whatever the preview said."""
    _, rows, mp = _load(file, mapping)
    if not mp["name"]:
        raise HTTPException(422, "Choose which column holds the lead’s name.")
    results = svc.analyze(db, ctx, rows, mp)
    try:
        out = svc.commit(db, ctx, results, on_duplicate)
    except svc.ImportFileError as e:
        raise HTTPException(422, str(e)) from None
    return out