# StellCodex browser layout check

This is a local-only rendering and interaction test. It uses fake users, a loopback API, the public STEP test fixture, and a synthetic GLB. It does **not** establish live Google OAuth, real CAD conversion, production audit persistence, or physical-device support.

1. Install the normal frontend dependencies and build: `cd frontend && BACKEND_API_ORIGIN=http://127.0.0.1:3091 npm run build`.
2. From the repository root, start the fixture: `node scripts/visual_qa/fixture.cjs`. In a separate terminal, start that build on loopback: `cd frontend && BACKEND_API_ORIGIN=http://127.0.0.1:3091 ./node_modules/.bin/next start -H 127.0.0.1 -p 3110`.
3. In a separate directory install the test dependency with `npm install playwright-core`, and install its Chromium with `npx playwright-core install chromium` or set `VISUAL_QA_CHROMIUM` to a compatible Chromium executable. Invoke `NODE_PATH=/absolute/test/directory/node_modules VISUAL_QA_OUT=/tmp/stellcodex-evidence node scripts/visual_qa/run.cjs` from the repository root.
4. Inspect screenshots for each profile: narrow portrait, Android portrait/landscape profiles, tablet and desktop. Before public release, separately verify real Google callback with both roles, the Android picker and actual STEP-to-GLB processing, and the durable admin audit on staging.

The test reads no real workspace data and will only connect to the loopback fixture. Do not run the fixture as a public service or point a deploy at it.
