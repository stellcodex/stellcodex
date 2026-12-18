# STELLCODEX Release Checklist

- External context gate (6/6)
  - `cd /var/www/stellcodex && ./scripts/external_context_checks.sh`
  - Canonical upload flow: authenticated session -> `POST /api/v1/files/upload` (`upload=@file`) -> `GET /api/v1/files/{file_id}/status`
  - Legacy alias: `POST /api/v1/upload` is deprecated and kept for backward compatibility (`file` or `upload` form field; same auth requirement as canonical)
- Frontend build
  - `cd frontend && npm run build`
- Backend unittest
  - `cd /var/www/stellcodex && python3 -m unittest -q backend/tests/test_hybrid_v1_geometry_merge_policy.py`
- Smoke gate
  - `cd /var/www/stellcodex && ./scripts/smoke_gate.sh`
- Nginx syntax
  - `nginx -t`
- Container health
  - `docker ps --format "table {{.Names}}\t{{.Status}}"`
- Health endpoints
  - `curl -sS http://127.0.0.1:8000/api/v1/health`
  - `curl -I -sS http://127.0.0.1:3000/`
- Log tail
  - `docker logs --tail 120 stellcodex-backend`
  - `docker logs --tail 120 stellcodex-worker`

### Parasolid worker acceptance

When an approved Parasolid reader is installed, set `PARASOLID_CONVERTER_BIN` to
the worker-local executable. Its CLI receives two positional arguments: the
original XT/XB path and the output GLB path. It must exit successfully and write
a GLB with embedded geometry. Validate it with a real Parasolid sample before
claiming XT/XB conversion support.
