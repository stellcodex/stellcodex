"""Operator-only, PostgreSQL-only staged schema repair and approved rule seed.

Never run at application startup. Default is a rollback-only dry run.
No rule values are supplied by the code. Use the approved, hashed rule document.
"""
from __future__ import annotations

import argparse
from hashlib import sha256
import json
import math
import os
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlsplit
from uuid import uuid4

FIELDS = {"materials", "draft_min_deg", "wall_mm_min", "wall_mm_max",
          "runner_mode_default", "hot_runner", "version"}
CANONICAL = {"id", "key", "value_json", "enabled", "description", "created_at", "updated_at"}
LEGACY = [
    {"id", "rule_version", "config_json", "is_active", "created_at", "updated_at"},
    {"id", "scope", "scope_id", "key", "value_json", "version", "updated_at"},
]
BACKUP = "rule_configs_legacy_empty_v1"

class RepairError(RuntimeError):
    pass


def checked_target(url: str, host: str, database: str) -> None:
    """Explicitly require intended non-secret host/database before any write."""
    parsed = urlsplit(url)
    if (parsed.scheme not in {"postgresql", "postgres"} or
            parsed.hostname != host.lower() or
            unquote(parsed.path.lstrip("/")) != database):
        raise RepairError("Database URL does not match approved host/database")
    # libpq URI query parameters can override the authority and database path.
    # Permit only the TLS options used by the supported Neon connection URLs.
    try:
        options = parse_qsl(parsed.query, keep_blank_values=True, strict_parsing=True)
    except ValueError:
        raise RepairError("Invalid database URL options") from None
    if any(key not in {"sslmode", "channel_binding"} for key, _ in options) or len({key for key, _ in options}) != len(options):
        raise RepairError("Unapproved or duplicate database URL option")
    if parsed.fragment or "," in (parsed.hostname or ""):
        raise RepairError("Ambiguous database target")


def validate_document(raw: bytes, expected_digest: str) -> dict:
    if sha256(raw).hexdigest() != expected_digest.lower():
        raise RepairError("Approved document SHA256 does not match")
    # Duplicate keys are never allowed in approved rule documents.
    def unique(pairs):
        out = {}
        for key, value in pairs:
            if key in out:
                raise RepairError("Duplicate key in rule document")
            out[key] = value
        return out
    try:
        data = json.loads(raw, object_pairs_hook=unique)
    except (TypeError, ValueError) as exc:
        raise RepairError("Invalid rule document") from None
    if not isinstance(data, dict) or set(data) != FIELDS:
        raise RepairError("Rule document must contain exactly the six required fields and version")
    v = data["version"]
    if not isinstance(v, str) or not v.strip() or v.strip() == "v0.0" or v != v.strip():
        raise RepairError("Explicit non-placeholder rule version is required")
    materials = data["materials"]
    if not isinstance(materials, list) or not materials or any(
            not isinstance(m, str) or not m.strip() for m in materials):
        raise RepairError("Invalid materials list")
    for key in ("draft_min_deg", "wall_mm_min", "wall_mm_max"):
        val = data[key]
        if isinstance(val, bool) or not isinstance(val, (int, float)) or not math.isfinite(val) or val <= 0:
            raise RepairError("Threshold must be a positive finite number")
    if data["wall_mm_min"] > data["wall_mm_max"]:
        raise RepairError("Wall thickness range is inverted")
    if data["runner_mode_default"] not in ("cold", "hot"):
        raise RepairError("Invalid runner mode")
    if data["hot_runner"] not in ("needs_approval", "allowed"):
        raise RepairError("Invalid hot runner policy")
    return data


def create_table(cur):
    cur.execute("""
        CREATE TABLE public.rule_configs (
          id uuid CONSTRAINT rule_configs_v2_pkey PRIMARY KEY,
          key varchar(128) NOT NULL CONSTRAINT uq_rule_configs_v2_key UNIQUE,
          value_json jsonb NOT NULL,
          enabled boolean NOT NULL,
          description text,
          created_at timestamptz NOT NULL,
          updated_at timestamptz NOT NULL
        )
    """)


def table_columns(cur) -> set[str]:
    cur.execute("""SELECT column_name FROM information_schema.columns
                   WHERE table_schema='public' AND table_name='rule_configs'""")
    return {row[0] for row in cur.fetchall()}


def verify_canonical(cur):
    cur.execute("""SELECT column_name, udt_name, is_nullable FROM information_schema.columns
                   WHERE table_schema='public' AND table_name='rule_configs'""")
    actual = {name: (typ, nullable) for name, typ, nullable in cur.fetchall()}
    wanted = {
        "id": ("uuid", "NO"), "key": ("varchar", "NO"),
        "value_json": ("jsonb", "NO"), "enabled": ("bool", "NO"),
        "description": ("text", "YES"), "created_at": ("timestamptz", "NO"),
        "updated_at": ("timestamptz", "NO"),
    }
    if actual != wanted:
        raise RepairError("Canonical column types/nullability mismatch")
    cur.execute("""SELECT EXISTS (
        SELECT 1 FROM pg_index i
        WHERE i.indrelid='public.rule_configs'::regclass
          AND i.indisunique AND i.indisvalid AND i.indpred IS NULL
          AND i.indnkeyatts=1
          AND pg_get_indexdef(i.indexrelid, 1, true)='key'
    )""")
    if not cur.fetchone()[0]:
        raise RepairError("Canonical key uniqueness not proven")


def existing_rows(cur):
    cur.execute("SELECT count(*) FROM public.rule_configs")
    return int(cur.fetchone()[0])


def migrate(cur):
    cols = table_columns(cur)
    if not cols:
        # A competing writer would make CREATE fail and roll back, not replace anything.
        create_table(cur)
        verify_canonical(cur)
        return "created canonical schema"
    cur.execute("LOCK TABLE public.rule_configs IN ACCESS EXCLUSIVE MODE")
    cols = table_columns(cur)
    if cols == CANONICAL:
        verify_canonical(cur)
        return "canonical schema already present"
    if cols not in LEGACY:
        raise RepairError("Unrecognized schema; manual review required")
    if existing_rows(cur):
        raise RepairError("Legacy rule table contains rows; no automatic migration")
    cur.execute("SELECT to_regclass('public.rule_configs_legacy_empty_v1')")
    if cur.fetchone()[0] is not None:
        raise RepairError("Legacy archive already exists; no automatic migration")
    cur.execute("""SELECT EXISTS (
        SELECT 1 FROM pg_constraint WHERE confrelid='public.rule_configs'::regclass
        UNION ALL
        SELECT 1 FROM pg_depend WHERE refobjid='public.rule_configs'::regclass
          AND classid='pg_rewrite'::regclass
    )""")
    if cur.fetchone()[0]:
        raise RepairError("Legacy table has referencing constraints or views; manual review required")
    # A known empty legacy schema is retained unchanged under an archive name.
    cur.execute("ALTER TABLE public.rule_configs RENAME TO rule_configs_legacy_empty_v1")
    create_table(cur)
    verify_canonical(cur)
    return "archived empty legacy schema and created canonical table"


def seed(cur, data: dict):
    if table_columns(cur) != CANONICAL:
        raise RepairError("Canonical schema repair must be completed first")
    cur.execute("LOCK TABLE public.rule_configs IN ACCESS EXCLUSIVE MODE")
    if table_columns(cur) != CANONICAL:
        raise RepairError("Rule schema changed; retry after verification")
    verify_canonical(cur)
    cur.execute("SELECT key, value_json, enabled FROM public.rule_configs")
    rows = cur.fetchall()
    if rows:
        if rows == [("hybrid_v1", data, True)]:
            return "approved configuration already present"
        raise RepairError("Existing configuration differs; refusing any overwrite")
    cur.execute("""INSERT INTO public.rule_configs
        (id,key,value_json,enabled,description,created_at,updated_at)
        VALUES (%s,'hybrid_v1',%s::jsonb,TRUE,'Owner-approved versioned rule seed',NOW(),NOW())""",
        (str(uuid4()), json.dumps(data, allow_nan=False, sort_keys=True)))
    cur.execute("SELECT key, value_json, enabled FROM public.rule_configs")
    if cur.fetchall() != [("hybrid_v1", data, True)]:
        raise RepairError("Seed readback differs; rollback")
    return "approved configuration inserted and read back"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=["migrate", "seed"])
    parser.add_argument("--expected-host", required=True)
    parser.add_argument("--expected-db", required=True)
    parser.add_argument("--document", type=Path)
    parser.add_argument("--approved-sha256")
    parser.add_argument("--apply", action="store_true", help="Commit instead of rollback")
    args = parser.parse_args()
    conn = None
    try:
        url = os.environ.get("DATABASE_URL", "")
        checked_target(url, args.expected_host, args.expected_db)
        if args.phase == "seed":
            if not args.document or not args.approved_sha256:
                raise RepairError("Seed requires approved document path and SHA256")
            data = validate_document(args.document.read_bytes(), args.approved_sha256)
        import psycopg2
        conn = psycopg2.connect(url, host=args.expected_host, dbname=args.expected_db,
                                connect_timeout=10, sslmode="verify-full")
        effective = conn.get_dsn_parameters()
        if effective.get("host", "").lower() != args.expected_host.lower() or effective.get("dbname") != args.expected_db or effective.get("hostaddr"):
            raise RepairError("Effective driver target differs from approved target")
        with conn.cursor() as cur:
            cur.execute("SELECT current_database()")
            if cur.fetchone()[0] != args.expected_db:
                raise RepairError("Server database identity differs")
            cur.execute("SET LOCAL lock_timeout='5s'")
            cur.execute("SET LOCAL statement_timeout='30s'")
            # Serialize this tool's own operations; table lock prevents ordinary writers.
            cur.execute("SELECT pg_advisory_xact_lock(875301406)")
            result = migrate(cur) if args.phase == "migrate" else seed(cur, data)
        if args.apply:
            conn.commit()
        else:
            conn.rollback()
        print(("APPLIED: " if args.apply else "DRY RUN (rolled back): ") + result)
        return 0
    except RepairError as exc:
        print("ABORTED: " + str(exc))
        return 1
    except Exception as exc:
        # Avoid leaking connection strings, rule values or SQL exception details.
        print("ABORTED: " + type(exc).__name__)
        return 1
    finally:
        if conn is not None:
            conn.close()

if __name__ == "__main__":
    raise SystemExit(main())
