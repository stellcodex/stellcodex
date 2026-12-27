# Isolated HTTPS owner web chat (7078)

Owner-approved additive service on the existing primary EC2 only. This profile supplements, does not replace, the original 7077 deployment or central Stell Hub. Maintain V10 closure and the existing API, authentication endpoint, database, vault, CAD, Render and DNS.

- Install the exact repository `gateway.py` and `web_gateway.py` under root-controlled `/opt/stell-owner-web-chat`, and the dedicated `stell-owner-web-chat.service` unit. Do not copy runtime Stell Hub code or its memory, tokens, environment, or management permissions.
- Reuse the root-owned owner-email-only `/etc/stell-owner-chat.conf` unchanged, after verifying that it contains only the owner-email key. Never display its value.
- Listen on 127.0.0.1:7078. Leave 7077 and 11434 unchanged. The web service revalidates each bearer via the existing fixed TLS auth endpoint; no redirects, no privileged management calls, no persistent memory. Uses the existing local model.
- Before TLS exposure: run the canonical and isolated gateway unit tests, confirm 7078 was free, V10 preflight, encrypted snapshot completion, verified isolated database restore evidence and genuine TLS, nginx syntax and renewal readiness. Verify local unauthorized/invalid sessions fail closed.
- Back up the existing exact TLS vhost outside sites-enabled. Add only `nginx-web-location.conf` to the TLS block, verify nginx syntax before reload. Verify anonymous and invalid HTTPS POST denial, GET denial, existing API health and unchanged 7077/11434 binding. If any check fails, restore saved vhost, validate/reload, and stop/disable/remove only the new service/files. Do not modify Render/Vercel or other routes.
- An authenticated two-turn conversation requires the owner's existing authorized browser session; do not extract or print its token. If unavailable, mark end-to-end owner chat unverified; the endpoint alone is not a completed UI cutover.
- Follow protected PR CI and release approval; preserve a pinned GitHub revision and backup verification evidence.
