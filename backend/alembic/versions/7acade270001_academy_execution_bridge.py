"""Dedicated Academy execution ledger; no control row or automatic enablement.

Revision ID: 7acade270001
Revises: c1d2e3f4a5b6
"""
revision="7acade270001"
down_revision="c1d2e3f4a5b6"
branch_labels=None
depends_on=None

DDL=(
"""CREATE TABLE academy_execution_control (
  account_scope VARCHAR(128) PRIMARY KEY,
  workspace VARCHAR(128) NOT NULL,
  session_id VARCHAR(128) NOT NULL,
  model_digest CHAR(64) NOT NULL,
  exam_version VARCHAR(128) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT FALSE
)""",
"""CREATE TABLE academy_execution_jobs (
  reservation VARCHAR(64) PRIMARY KEY,
  account_scope VARCHAR(128) NOT NULL REFERENCES academy_execution_control(account_scope),
  session_id VARCHAR(128) NOT NULL,
  model_digest CHAR(64) NOT NULL,
  exam_version VARCHAR(128) NOT NULL,
  step_id VARCHAR(128) NOT NULL,
  checkpoint_digest CHAR(64) NOT NULL,
  stage VARCHAR(16) NOT NULL CHECK(stage IN ('foundation','specialist')),
  execution_kind VARCHAR(32) NOT NULL CHECK((stage='foundation' AND execution_kind='foundation-local-smoke') OR (stage='specialist' AND execution_kind='qwen-provider')),
  slot BIGINT NOT NULL, created_ms BIGINT NOT NULL, day CHAR(10) NOT NULL,
  reserve BIGINT NOT NULL CHECK(reserve > 0),
  status VARCHAR(32) NOT NULL CHECK(status IN ('reserved','inflight','unknown','cancelled','assessment_pending')),
  actual BIGINT, evidence_sha256 CHAR(64),
  CHECK((status='assessment_pending' AND evidence_sha256 IS NOT NULL AND actual IS NOT NULL AND ((execution_kind='foundation-local-smoke' AND actual=0) OR (execution_kind='qwen-provider' AND actual BETWEEN 1 AND 4096))) OR (status<>'assessment_pending' AND actual IS NULL AND evidence_sha256 IS NULL)),
  UNIQUE(account_scope,slot)
)""",
"CREATE INDEX academy_execution_jobs_scope_status ON academy_execution_jobs(account_scope,status)",
"CREATE INDEX academy_execution_jobs_scope_day ON academy_execution_jobs(account_scope,day)",
"""CREATE TABLE academy_execution_challenges (
  nonce VARCHAR(32) PRIMARY KEY,
  account_scope VARCHAR(128) NOT NULL REFERENCES academy_execution_control(account_scope),
  phase VARCHAR(16) NOT NULL CHECK(phase IN ('reserve','begin')),
  reservation VARCHAR(64),
  step_id VARCHAR(128) NOT NULL,
  checkpoint_digest CHAR(64) NOT NULL,
  stage VARCHAR(16) NOT NULL CHECK(stage IN ('foundation','specialist')),
  execution_kind VARCHAR(32) NOT NULL CHECK((stage='foundation' AND execution_kind='foundation-local-smoke') OR (stage='specialist' AND execution_kind='qwen-provider')),
  expires_ms BIGINT NOT NULL, consumed BOOLEAN NOT NULL DEFAULT FALSE
)""",
"CREATE INDEX academy_challenges_scope ON academy_execution_challenges(account_scope,consumed,expires_ms)",
)


def upgrade():
    from alembic import op
    for stmt in DDL:op.execute(stmt)


def downgrade():
    # Rollback normally means source revert/disable, retaining durable history.
    # Refuse destructive migration rollback whenever an installation exists.
    from alembic import op
    from sqlalchemy import text
    bind=op.get_bind()
    for name in ("academy_execution_jobs","academy_execution_challenges","academy_execution_control"):
        if bind.execute(text("SELECT EXISTS (SELECT 1 FROM "+name+")")).scalar():
            raise RuntimeError("Academy ledger not empty; retain evidence and disable bridge")
    for name in ("academy_execution_challenges","academy_execution_jobs","academy_execution_control"):
        op.drop_table(name)
