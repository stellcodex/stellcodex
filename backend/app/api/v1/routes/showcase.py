from uuid import UUID, uuid4
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.db.session import get_db
from app.security.deps import get_current_principal
from app.models.share import Share
from app.models.file import UploadFile
from app.services.drive import hidden_folders

router = APIRouter()


class Profile(BaseModel):
    name: str = Field(max_length=80)
    role: str = Field(max_length=100)
    company: str = Field(max_length=100)
    bio: str = Field(max_length=600)
    published: bool = False
    selected: list[UUID] = Field(max_length=24)


def init(db):
    db.execute(text("""CREATE TABLE IF NOT EXISTS sc_portfolios (
        owner_id uuid PRIMARY KEY, slug uuid UNIQUE NOT NULL, profile jsonb NOT NULL)"""))


def owner_id(principal=Depends(get_current_principal)):
    if principal.typ != "user" or not principal.user_id:
        raise HTTPException(401)
    return principal.user_id


def available(db, owner, selected=None):
    hidden = hidden_folders(db, str(owner))
    query = db.query(Share, UploadFile).join(UploadFile, Share.file_id == UploadFile.file_id).filter(
        Share.created_by_user_id == owner, UploadFile.owner_user_id == owner,
        Share.revoked_at.is_(None), Share.expires_at > datetime.utcnow(),
        Share.permission.in_(("view", "download")), UploadFile.status == "ready")
    if selected is not None:
        query = query.filter(Share.id.in_(selected))
    result = []
    for s, f in query.order_by(Share.created_at.desc()):
        meta = f.meta or {}
        if meta.get("drive_bin") or meta.get("project_id") in hidden or (s.permission == "view" and not f.gltf_key):
            continue
        row = dict(name=f.original_filename, permission=s.permission, protected=s.token.startswith("p_"),
                   expires=s.expires_at.isoformat()+"Z")
        if selected is None:
            row["id"] = str(s.id)
        else:
            row["token"] = s.token
        result.append(row)
    return result


@router.get("/portfolio/me")
def mine(response: Response, owner=Depends(owner_id), db: Session=Depends(get_db)):
    response.headers["Cache-Control"] = "private, no-store"
    init(db)
    row = db.execute(text("SELECT slug,profile FROM sc_portfolios WHERE owner_id=:o"), {"o":owner}).first()
    return {"slug":row.slug if row else None, "profile":row.profile if row else None, "links":available(db, owner)}


@router.post("/portfolio/me")
def save(data: Profile, owner=Depends(owner_id), db: Session=Depends(get_db)):
    init(db)
    if data.published and not data.name.strip():
        raise HTTPException(422, "Ad gerekli")
    valid = {r["id"] for r in available(db, owner)}
    if any(str(x) not in valid for x in data.selected):
        raise HTTPException(409, "Paylaşımları yenileyin.")
    slug = db.scalar(text("""INSERT INTO sc_portfolios(owner_id,slug,profile)
        VALUES (:o,:s,CAST(:p AS jsonb)) ON CONFLICT(owner_id)
        DO UPDATE SET profile=excluded.profile RETURNING slug"""),
        {"o":owner,"s":str(uuid4()),"p":data.model_dump_json()})
    db.commit()
    return {"slug":slug}


@router.get("/portfolio/public/{slug}")
def public(slug: UUID, response: Response, db: Session=Depends(get_db)):
    response.headers["Cache-Control"] = "private, no-store"
    init(db)
    row = db.execute(text("SELECT owner_id,profile FROM sc_portfolios WHERE slug=:s"), {"s":slug}).first()
    if not row or not row.profile["published"]:
        raise HTTPException(404)
    profile = Profile(**row.profile)
    return {"profile":profile.model_dump(exclude={"selected"}),"links":available(db,row.owner_id,profile.selected)}
