# Academy internal execution bridge (review only)

Backend persists Orchestra execution decisions; Stell AI retains the
Foundation/session/checkpoint and assessment authority. This additive candidate
does not start a scheduler, execute a provider call, or promote any learning.
It does not provision a binding, migration, secret, key or provider session.

## Admission and service trust

The route is excluded from OpenAPI and returns 503 until
`STELL_ACADEMY_BRIDGE_ENABLED=1` and all following configuration is present:
- `STELL_ACADEMY_INTERNAL_TOKEN`: a dedicated 64 lowercase hex scoped service
  token, not the general internal/bootstrap token. Keep it in the existing
  authorized secret store; never log or return it.
- `STELL_ACADEMY_BINDING_JSON`: the existing owner-account scope, workspace,
  original Foundation session ID, original model digest and exam version.
  The backend control row must exactly match it and default disabled.
- `STELL_ACADEMY_QUOTA_PUBLIC_KEY`: pinned Ed25519 public key of the existing
  authorized signed quota broker, canonical unpadded base64url.
- `STELL_ACADEMY_ADMISSION_PUBLIC_KEY`: a different pinned Ed25519 key of the
  existing deployment/Academy attestation authority.
- `STELL_ACADEMY_ADMISSION_PATH`: private operator-controlled mounted signed
  admission envelope, refreshed by the actual existing authority. It proves
  context_ok, state alignment, owner approval, resource readiness, exact
  original binding, exact next step/checkpoint, and Foundation readiness before
  specialist work. The issuer is NOT implemented or fabricated here.

The bridge uses the existing backend database pool. Do not grant Orchestra a
direct production DB credential or run a second scheduler. Restrict these
routes to the private authenticated service network and TLS; deny access on the
public ingress and redact the new token header before release. Neither the
existing frontend admin token nor client-submitted readiness flags authorize
a reservation. No source data or held-out exam contents are passed through this
interface.

## Internal sequence

All requests are POST with JSON, dedicated `X-Academy-Token`, under
`/api/v1/internal/academy/`. Request bodies are bounded, and ambiguous JSON is
rejected. Only the following actions exist:

- challenge: phase (reserve/begin), reservation (null or exact ID), plan
  (step_id, checkpoint_digest, stage). The server generates a random nonce
  bound to plan and phase, valid for 60 seconds.
- reserve: plan, nonce, quota_envelope. Verify signature, model, account,
  workspace, expiry, current free-only state and prior stable observation;
  consume nonce transactionally and reserve at most one evaluation per ten
  minutes. Four simultaneous unconsumed challenges at most.
- begin: the same plus reservation, with a second signed quota reading tied to
  a fresh challenge. Recheck admission and the DB control, slot, binding and
  reservation. A successful transition marks one request in-flight. The actual
  evaluated model call is outside this service and must be a reviewed single
  bounded executor with no retry/fallback.
- finish: reservation, actual_tokens, evidence_sha256, transitions an in-flight
  reservation to assessment_pending (never certified/learned).
- abort: reservation and boolean uncertain. A possibly dispatched request
  remains unknown and blocks later work until audited reconciliation.

V12.1 policy retained: 4096 tokens reserved, 4096 safety/lag allowance, 10,000
UTC-day reservation cap (max two reserved evaluations/day), no paid fallback.
V12.2 provider receipt contract is verified independently at this boundary.
Quota freshness <=60s, minimum 5 minutes until expiry, protection stable for
30 minutes. Lock/statement timeout, second freshness check and signed admission
bound to the plan mitigate delayed dispatch. Provider authority must still
enforce actual free-only at the model endpoint.

The migration is opt-in after release review. It creates only empty control,
job and challenge tables. It refuses a destructive downgrade if history or an
installation exists. Pause via the existing authorized DB control and keep the
bridge available to finish/abort in-flight evidence. Rollback source and
disable without removing history. Unknown jobs never automatically replay.

## Tests and limits

TestClient exercises the real route with synthetic signed receipts and a
disposable SQL store, using SQLite only for local unit tests. CI repeats the
same tests against actual temporary PostgreSQL. The tests do not boot the
complete production app, prove actual provider quota, provision the real
admission issuer, validate TLS ingress or execute a real Foundation evaluation.
No real credentials or archives enter the tests.

Live deployment remains blocked until the existing Academy/Orchestra ports,
real Foundation checkpoint, admission issuer, quota broker and exact model/
workspace/account binding are accepted together. Do not set enabled based on
CI or an owner report alone. No new paid resources are required by these tests.
