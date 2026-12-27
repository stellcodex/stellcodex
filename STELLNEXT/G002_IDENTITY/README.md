# G-002 — isolated shared identity and data protection lab

**Scope:** executable reference in STELLNEXT; explicitly not a production authentication service. It never imports the current app, reads existing credentials, connects to Neon/AWS/Vercel services, or modifies deployed systems. The only listener is a temporary 127.0.0.1 socket. All fixture identities, signing keys, AES keys, tokens, SQLite files and key recovery material are generated in memory/temporary storage and discarded. No cloud resource or external API is created.

## Run

Python 3.12 with the listed dependencies already installed in an isolated environment:

```bash
python3 -B STELLNEXT/G002_IDENTITY/run_acceptance.py --report /tmp/g002-evidence.json
```

No new packages were installed for the acceptance execution. Dependencies are pinned to observed lab versions; production lockfile/SBOM/SCA and maintained IdP are separate work.

## Contract

- Local test IdP: OIDC-style discovery/JWKS, Authorization Code + S256 PKCE, exact registered redirects, per-flow state/nonce, one-time codes, separate CAD and Doc relying parties sharing an IdP session. RSA-signed access and ID tokens have distinct types/audiences; resource API checks issuer, signature, expiration, and active server-side session. Two devices have separate sessions. Refresh token hashes rotate atomically and reuse revokes the family. A restored lab invalidates old session families, pending codes and IdP cookies rather than resurrecting credentials. The local login endpoint is a test fixture; it is not an OAuth password grant or full/certified OIDC implementation.
- Password hash via scrypt, TOTP second factor with counter replay protection, limited failed attempts, HttpOnly local cookie; no real enrolled users. HTTPS/Secure cookies, external managed IdP, MFA enrollment/recovery and distributed rate limits required before production.
- For every resource request, tenant and role come from the server-side membership, never a client-supplied role. Owner/member upload; viewer read-only; foreign tenant resources are denied. File path cannot escape tenant or filesystem (opaque ID and SQLite).
- File data AES-256-GCM with random per-file DEK and unique random nonce; versioned key-encryption key wraps DEK with tenant/file binding. Recovery bundle separately encrypted and authenticated; old/new key versions and tamper/wrong-key refusal tested. Local DB contains only generated fixture identities; full production database encryption/KMS/Drive backup is outside this lab.
- Upload is bounded at 1 MiB; only validated plain UTF-8 text is clean. EICAR test marker and archives/unknown/PDF are quarantined and cannot be downloaded. This fail-closed test scanner is **not production antivirus**; real malware/format scanning adapter, async pipeline, and safe PDF/CAD parsing require separate implementation.
- Rollback exercises a real SQLite snapshot and encrypted key bundle restored into a new local service; tests confirm both old/new encrypted objects and absence of a post-snapshot mutation. Does not claim AWS disaster recovery.
- Release cap: no cloud/paid API requests, no active key/vault access. The acceptance harness blocks non-loopback socket connections and DNS inside its process, including a deliberate negative probe before any connection (not an OS firewall). Local targeted secret scan includes source and in-memory generated credential matching; it is not a comprehensive vulnerability/SCA scan.

## Design references

- OAuth security best practices: [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html), especially PKCE and refresh rotation.
- [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html): signed ID token, issuer/audience/nonce.
- [Cryptography AEAD](https://cryptography.io/en/stable/hazmat/primitives/aead/): authenticated encryption and nonce constraints.

## Migration boundary

Existing GitHub source includes Google OAuth route, JWT/cookie functions, user/tenant models, token revocation and frontend session APIs. Existing interfaces and current keys remain untouched. Future production adoption must first validate an explicitly approved, separate staging deployment with mature IdP and KMS, map existing JWT/user claims through an adapter, verify tenant membership migration, test both legacy and new sessions, canary/rollback, and obtain owner release approval. Never replace the active JWT or vault with ephemeral lab material. No production SSO claim is made.

The acceptance runner executes the real HTTP assertions, including concurrent refresh reuse, malformed/expired/wrong-issuer/wrong-audience JWTs, 100 cross-tenant requests (five operation families), owner/member/viewer RBAC, MFA failure/replay, upload quarantine, authenticated key restoration, snapshot rollback and non-loopback connection blocking. The redacted [ACCEPTANCE.json](ACCEPTANCE.json) contains measured outcomes, timestamps, dependency versions and source hashes; no tokens, passwords, fixture files or key material are committed. It is local staging evidence, not an external audit or a deployment.

G-002 remains IN_PROGRESS until the acceptance evidence is reviewed and any remaining release criteria and owner closure are approved.
