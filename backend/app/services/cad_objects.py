"""Small, private database objects with a transactional storage budget."""
from fastapi import HTTPException
from sqlalchemy import text


def save(db, file_id, objects):
    db.execute(text("SELECT pg_advisory_xact_lock(73194281)"))
    db.execute(text("""
        CREATE TABLE IF NOT EXISTS compact_cad_objects (
            file_id varchar(40) REFERENCES uploaded_files(file_id) ON DELETE CASCADE,
            object_key text NOT NULL,
            payload bytea NOT NULL,
            PRIMARY KEY(file_id, object_key)
        )
    """))
    used = db.scalar(text("SELECT COALESCE(sum(octet_length(payload)),0) FROM compact_cad_objects"))
    if used + sum(map(len, objects.values())) > 64 * 1024 ** 2:
        raise HTTPException(507, "CAD depolama sınırına ulaşıldı.")
    db.execute(text("""
        INSERT INTO compact_cad_objects (file_id, object_key, payload)
        VALUES (:id, :key, :data)
    """), [{"id": file_id, "key": key, "data": data} for key, data in objects.items()])


def read(db, file_id, key):
    value = db.scalar(text("""
        SELECT payload FROM compact_cad_objects WHERE file_id=:id AND object_key=:key
    """), {"id": file_id, "key": key})
    if value is None:
        raise HTTPException(404, "Object not found")
    return bytes(value)
