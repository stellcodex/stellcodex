"""Private CAD checkpoints. ORCHESTRA owns workflow state and calls STELL.AI."""

import logging
import math
import os

from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.v1.routes.files import _validate_upload
from app.core.format_registry import infer_mime_from_bytes
from app.db.session import get_db
from app.models.user import User
from app.services.auth_access import normalize_email, user_is_active
from app.models.core import Project, Privacy
from app.models.file import UploadFile as Stored
from app.models.orchestrator import OrchestratorSession
from app.security.deps import Principal, get_current_principal
from app.services import cad_objects, drive
from app.services.compact_stl import BUCKET
from app.services.file_versions import sync_current_file_version
from app.services.orchestra_client import sync_orchestrator_file
from app.services.scan import safe_upload
from app.services.tenants import ensure_owner_tenant_id

router = APIRouter(prefix="/stellcad", tags=["stellcad"])
log = logging.getLogger(__name__)
LIMIT = 10 * 1024 * 1024


class Feature(BaseModel):
    x: float | None = Field(default=None, ge=-1e9, le=1e9)
    y: float | None = Field(default=None, ge=-1e9, le=1e9)
    target: str | None = Field(default=None, min_length=1, max_length=256)
    occurrence: str | None = Field(default=None, pattern=r"^[0-9a-f]{32}$")
    solid: int | None = Field(default=None, ge=0, le=9999, strict=True)
    profile: str | None = Field(default=None, max_length=8192)
    action: Literal[
        "Sketch",
        "Shell",
        "Push",
        "Pull",
        "Extrude",
        "Hole",
        "union",
        "intersection",
        "Fillet",
        "Chamfer",
    ]
    size: float = Field(gt=0, le=1e9)
    index: int = Field(ge=1, lt=500)


class Plate(BaseModel):
    action: Literal["Height", "Cut", "Hole", "Fillet", "Chamfer"] | None = None
    size: float | None = Field(default=None, gt=0, le=80)
    radius: float = Field(default=5, gt=0, lt=22)
    diameter: float = Field(default=14, gt=0, lt=44)
    height: float = Field(ge=1, le=80)
    corner: Literal["", "Fillet", "Chamfer"]
    hole: bool
    label: str = Field(max_length=200)


SolidIndex = Annotated[int, Field(strict=True, ge=0, lt=10000)]


class SolidView(BaseModel):
    count: int = Field(strict=True, ge=2, le=10000)
    active: SolidIndex | None = None
    hidden: list[SolidIndex] = Field(max_length=10000)


class Snapshot(BaseModel):
    view: SolidView | None = None
    name: str = Field(min_length=1, max_length=120)
    parent: str | None = Field(default=None, pattern=r"^scx_[a-f0-9-]{36}$")
    material: Literal["Rijit", "Sert", "Esnek"]
    history: list[str] = Field(min_length=1, max_length=500)
    steps: list[Plate] | None = Field(default=None, min_length=1, max_length=500)
    features: list[Feature] = Field(default_factory=list, max_length=499)
    dimensions: tuple[float, float, float]
    volume: float


def member(principal: Principal = Depends(get_current_principal), db: Session = Depends(get_db)):
    if principal.typ != "user" or not principal.user_id:
        raise HTTPException(401, "Oturum gerekli")
    allowed = normalize_email(os.getenv("STELLCAD_OWNER_EMAIL"))
    user = db.get(User, UUID(str(principal.user_id)))
    if (not allowed or not user or not user_is_active(user)
            or user.auth_provider != "google" or not user.google_sub
            or normalize_email(user.email) != allowed):
        raise HTTPException(403, "STELLCAD erişimi kapalı")
    return principal.user_id


def owned(db, owner):
    hidden = drive.hidden_folders(db, owner)
    query = db.query(Stored).filter(
        Stored.owner_user_id == UUID(owner),
        Stored.archived_at.is_(None),
        Stored.visibility != "hidden",
        Stored.bucket == BUCKET,
        Stored.meta["stellcad"]["revision"].as_integer() > 0,
    )
    if hidden:
        query = query.filter(~Stored.meta["project_id"].as_string().in_(hidden))
    return query


def lookup(db, owner, file_id):
    row = owned(db, owner).filter(Stored.file_id == file_id).first()
    if not row:
        raise HTTPException(404, "Kayıt bulunamadı")
    return row


def describe(db, row):
    session = db.query(OrchestratorSession).filter_by(file_id=row.file_id).first()
    decision = session.decision_json if session else {}
    workflow = None
    if decision.get("rule_version"):
        workflow = dict(
            state=session.state,
            gate=session.status_gate,
            flags=session.risk_flags,
            rule=session.rule_version,
            method=decision.get("manufacturing_method"),
            confidence=session.confidence,
        )
    return dict(
        id=row.file_id,
        project=row.meta["project_id"],
        filename=row.original_filename,
        workflow=workflow,
        **row.meta["stellcad"],
    )


@router.get("/saves")
def saves(owner=Depends(member), db: Session = Depends(get_db)):
    rows = owned(db, owner).order_by(Stored.created_at.desc()).all()
    return [
        dict(
            id=r.file_id,
            name=r.meta["stellcad"]["name"],
            revision=r.meta["stellcad"]["revision"],
            created=r.created_at,
        )
        for r in rows
    ]


@router.get("/saves/{file_id}")
def details(file_id: str, owner=Depends(member), db: Session = Depends(get_db)):
    return describe(db, lookup(db, owner, file_id))


@router.get("/saves/{file_id}/content")
def content(file_id: str, owner=Depends(member), db: Session = Depends(get_db)):
    row = lookup(db, owner, file_id)
    return Response(
        cad_objects.read(db, row.file_id, row.object_key),
        media_type="application/octet-stream",
        headers={"Cache-Control": "private, no-store"},
    )


@router.get("/saves/{file_id}/source")
def source(file_id: str, owner=Depends(member), db: Session = Depends(get_db)):
    row = lookup(db, owner, file_id)
    if not row.meta["stellcad"].get("features"):
        raise HTTPException(404, "Kaynak yok")
    return Response(
        cad_objects.read(db, file_id, row.object_key + ".source"),
        media_type="application/octet-stream",
        headers={"Cache-Control": "private, no-store"},
    )


@router.post("/saves/{file_id}/sync")
def sync(file_id: str, owner=Depends(member), db: Session = Depends(get_db)):
    lookup(db, owner, file_id)
    # Runtime callbacks need a separate connection and a committed file.
    db.commit()
    try:
        sync_orchestrator_file(file_id)
    except (HTTPException, OSError, ValueError):
        log.warning("STELLCAD sync pending for %s", file_id)
    return describe(db, lookup(db, owner, file_id))


@router.post("/saves", status_code=201)
def save(
    snapshot: str = Form(..., max_length=100000),
    upload: UploadFile = File(...),
    source_file: UploadFile | None = File(None),
    owner=Depends(member),
    db: Session = Depends(get_db),
):
    try:
        state = Snapshot.model_validate_json(snapshot)
    except ValidationError:
        raise HTTPException(422, "Geçersiz proje verisi")
    if any("\x00" in item for item in state.history):
        raise HTTPException(422, "Geçersiz geçmiş")
    state.name = drive.check_name(state.name)
    if not all(0 < n <= 1e18 for n in (*state.dimensions, state.volume)) or any(
        not s or len(s) > 250 for s in state.history
    ):
        raise HTTPException(422, "Ölçü veya geçmiş geçersiz")
    filename = drive.check_name(upload.filename or "")
    ext = filename.rsplit(".", 1)[-1].lower()
    data = upload.file.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise HTTPException(413, "10 MB sınırı")
    if (
        not data
        or len(filename) > 255
        or ext not in {"step", "stp", "stl", "3mf", "glb"}
    ):
        raise HTTPException(422, "Geçersiz CAD dosyası")
    _validate_upload(
        "application/octet-stream",
        len(data),
        filename,
        infer_mime_from_bytes(data[:8192], filename),
    )
    if state.view is not None:
        view = state.view
        if (
            ext not in ("step", "stp")
            or len(set(view.hidden)) != len(view.hidden)
            or any(index >= view.count for index in view.hidden)
            or (
                view.active is not None
                and (view.active >= view.count or view.active in view.hidden)
            )
        ):
            raise HTTPException(422, "Geçersiz gövde görünümü")
    if state.steps and (
        ext != "stl" or [step.label for step in state.steps] != state.history
    ):
        raise HTTPException(422, "Plaka geçmişi tutarsız")
    if not safe_upload(filename, data):
        raise HTTPException(422, "Dosya güvenlik kontrolünden geçemedi")
    original = b""
    if bool(state.features) != bool(source_file) or (state.features and state.steps):
        raise HTTPException(422, "Parametrik kaynak tutarsız")
    if source_file:
        last = 0
        for feature in state.features:
            if (
                (feature.action == "Sketch") != bool(feature.profile)
                or (feature.occurrence is not None and feature.solid is None)
                or (
                    feature.solid is not None
                    and (ext not in ("step", "stp") or feature.action == "Sketch")
                )
                or (feature.action == "Sketch" and feature.index != 1)
                or (feature.x is None) != (feature.y is None)
                or (feature.x is not None and feature.action != "Hole")
                or feature.index <= last
                or feature.index >= len(state.history)
                or (
                    ext not in ("step", "stp")
                    and feature.action
                    in (
                        "Sketch",
                        "Shell",
                        "Push",
                        "Pull",
                        "Extrude",
                        "Fillet",
                        "Chamfer",
                    )
                )
                or (
                    feature.action in ("Shell", "Push", "Pull", "Extrude")
                    and not (feature.target or "").startswith("face/plane/")
                )
                or (
                    feature.target is not None
                    and feature.action not in ("Shell", "Push", "Pull", "Extrude")
                    and (
                        feature.action not in ("Fillet", "Chamfer")
                        or not feature.target.startswith("edge/")
                    )
                )
            ):
                raise HTTPException(422, "Geçersiz komut dizisi")
            last = feature.index
        original = source_file.file.read(LIMIT + 1)
        if not original or len(original) > LIMIT:
            raise HTTPException(413, "Kaynak boyutu geçersiz")
        _validate_upload(
            "application/octet-stream",
            len(original),
            filename,
            infer_mime_from_bytes(original[:8192], filename),
        )
        if not safe_upload(filename, original):
            raise HTTPException(422, "Kaynak güvenlik kontrolünden geçemedi")
    db.execute(text("SELECT pg_advisory_xact_lock(73194282)"))
    revision = 1
    if state.parent:
        parent = lookup(db, owner, state.parent)
        previous = parent.meta["stellcad"]
        project = (
            db.query(Project)
            .filter_by(id=UUID(parent.meta["project_id"]), owner_id=owner)
            .first()
        )
        if (
            not project
            or owned(db, owner)
            .filter(Stored.meta["stellcad"]["parent"].as_string() == parent.file_id)
            .first()
        ):
            raise HTTPException(409, "Daha yeni bir kayıt var. Son sürümü açın.")
        state.name = previous["name"]
        revision += previous["revision"]
    else:
        project = Project(name=state.name, owner_id=owner, privacy=Privacy.PRIVATE)
        db.add(project)
        db.flush()
    key = f"uploads/{owner}/{uuid4()}/original"
    meta = dict(
        project_id=str(project.id),
        kind="3d",
        mode="brep" if ext in ("stp", "step") else "mesh",
        stored_only=True,
        virus_scan_status="clean",
        stage="ready",
        progress_percent=100,
        dfm_findings={
            "risk_flags": ["unknown_critical_geometry"],
            "status_gate": "NEEDS_APPROVAL",
        },
        stellcad=dict(**state.model_dump(mode="json"), revision=revision),
        geometry_meta_json=dict(
            bbox=dict(zip("xyz", state.dimensions)),
            diagonal=math.hypot(*state.dimensions),
            volume=state.volume,
            source="stellcad_client",
            material=state.material,
        ),
    )
    row = Stored(
        owner_sub=owner,
        owner_user_id=UUID(owner),
        tenant_id=ensure_owner_tenant_id(db, owner),
        is_anonymous=False,
        bucket=BUCKET,
        object_key=key,
        original_filename=filename,
        content_type="application/octet-stream",
        size_bytes=len(data) + len(original),
        status="ready",
        visibility="private",
        privacy="private",
        meta=meta,
        decision_json={},
        folder_key=f"project/{project.id}/3d/{meta['mode']}",
    )
    db.add(row)
    db.flush()
    objects = {key: data}
    if original:
        objects[key + ".source"] = original
    cad_objects.save(db, row.file_id, objects)
    sync_current_file_version(db, row, created_by_user_id=UUID(owner))
    file_id = row.file_id
    db.commit()
    return sync(file_id, owner, db)
