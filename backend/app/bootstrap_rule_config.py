"""Inspect or initialize the reviewed CAD baseline in an empty database."""
from __future__ import annotations

import argparse

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert

from app.core.hybrid_v1_config import hybrid_v1_config_dict
from app.db.session import SessionLocal
from app.models.rule_config import RuleConfig
from app.services.rule_configs import HYBRID_V1_RULE_CONFIG_KEY, load_hybrid_v1_config

BASELINE_VERSION = "hybrid-v1-default-1"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expected-database", required=True)
    parser.add_argument("--apply", action="store_true", help="Insert the baseline only in an empty rule table")
    args = parser.parse_args()

    with SessionLocal() as db:
        current = db.execute(text("SELECT current_database()")).scalar_one()
        if current != args.expected_database:
            parser.exit(2, "Database name differs from the explicitly expected database. Nothing changed.\n")

        if args.apply:
            # Serialize the empty-table check with a concurrent bootstrap or administration write.
            db.execute(text("SET LOCAL lock_timeout = '5s'"))
            db.execute(text("LOCK TABLE rule_configs IN SHARE ROW EXCLUSIVE MODE"))
        has_rules = db.query(RuleConfig.id).first() is not None
        if has_rules:
            _, version = load_hybrid_v1_config(db)
            print(f"CAD policy verified (existing, version={version}).")
            return 0
        if not args.apply:
            parser.exit(2, "CAD rule table is empty. No changes made; review the baseline before using --apply.\n")

        policy = hybrid_v1_config_dict()
        statement = insert(RuleConfig).values(
            key=HYBRID_V1_RULE_CONFIG_KEY,
            value_json={**policy, "scope": "global", "version": BASELINE_VERSION},
            enabled=True,
            description="Reviewed default CAD baseline; manufacturing approvals remain required.",
        ).on_conflict_do_nothing(index_elements=[RuleConfig.key])
        db.execute(statement)
        _, version = load_hybrid_v1_config(db)
        db.commit()
        print(f"CAD policy verified (initialized, version={version}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
