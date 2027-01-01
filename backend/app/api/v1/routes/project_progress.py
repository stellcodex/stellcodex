"""Private transport for Next.js after studioOwner and board schema validation."""
import json
import os
import secrets
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from functools import lru_cache
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

router = APIRouter()


class Owner(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    owner: str = Field(pattern="^[0-9a-f]{64}$")


class Read(Owner):
    read: Literal[True]


class Write(Owner):
    revision: str = Field(pattern="^([0-9a-f]{32})?$")
    board: dict


def require_service(authorization: str = Header(default="")):
    token = os.getenv("STELL_PROGRESS_SERVICE_TOKEN", "")
    if len(token) < 32 or not secrets.compare_digest(
        authorization.encode(), ("Bearer " + token).encode()
    ):
        raise HTTPException(403, "Erişim reddedildi")


@lru_cache(maxsize=1)
def panel_engine():
    # The primary application may use a different database during migration.
    url = os.getenv("STELL_PROGRESS_DATABASE_URL")
    if not url:
        raise HTTPException(503, "Panel veritabanı tanımlanmadı")
    try:
        parsed = make_url(url)
        if parsed.get_backend_name() != "postgresql":
            raise ValueError()
        return create_engine(parsed, pool_pre_ping=True, pool_size=2, max_overflow=1,
                             connect_args={"connect_timeout": 5}, hide_parameters=True)
    except (ValueError, ImportError, SQLAlchemyError):
        raise HTTPException(503, "Panel bağlantısı geçersiz") from None


def database():
    with Session(panel_engine()) as db:
        yield db


@router.post("/project-progress", include_in_schema=False, dependencies=[Depends(require_service)])
def progress(data: Read | Write, response: Response, db: Session = Depends(database)):
    response.headers["Cache-Control"] = "private, no-store"
    try:
        if isinstance(data, Read):
            row = db.execute(text("""
                SELECT board, revision FROM public.stell_project_progress
                WHERE owner_hash = :owner
            """), {"owner": data.owner}).one_or_none()
            if row is None:
                return {"board": None, "revision": ""}
            return {"board": row.board, "revision": str(row.revision).replace("-", "")}

        board = json.dumps(data.board, ensure_ascii=False, separators=(",", ":"))
        if len(board.encode()) > 2_000_000:
            raise HTTPException(413, "Kayıt çok büyük")
        revision = uuid4().hex
        # INSERT and UPDATE must stay separate. An upsert with a stale
        # revision could silently recreate a missing or restored record.
        if data.revision:
            query = """
                UPDATE public.stell_project_progress SET board = CAST(:board AS jsonb),
                    revision = CAST(:revision AS uuid), updated_at = now()
                WHERE owner_hash = :owner AND revision = CAST(:previous AS uuid)
                RETURNING revision
            """
        else:
            query = """
                INSERT INTO public.stell_project_progress (owner_hash, revision, board)
                VALUES (:owner, CAST(:revision AS uuid), CAST(:board AS jsonb))
                ON CONFLICT (owner_hash) DO NOTHING RETURNING revision
            """
        saved = db.execute(text(query), {
            "owner": data.owner, "revision": revision, "board": board, "previous": data.revision,
        }).scalar_one_or_none()
        if saved is None:
            db.rollback()
            raise HTTPException(409, "Kayıt başka bir oturumda değişti")
        db.commit()
        return {"board": data.board, "revision": revision}
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(503, "Kayıt servisi kullanılamıyor") from None
