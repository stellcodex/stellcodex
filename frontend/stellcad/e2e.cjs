// Local production server only. Use a disposable member and a fresh browser context.
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { chromium } = require("playwright-core");
const { STELLCAD_EMAIL, STELLCAD_PASSWORD, STELLCAD_TEST_DIR, CHROMIUM_PATH } =
  process.env;
const origin = "http://127.0.0.1:3010";
async function run() {
  assert(
    STELLCAD_EMAIL && STELLCAD_PASSWORD && STELLCAD_TEST_DIR && CHROMIUM_PATH,
    "See stellcad/README.md for local test settings",
  );
  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const context = await browser.newContext({ baseURL: origin });
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      return url.origin === origin || !/^https?:$/.test(url.protocol)
        ? route.continue()
        : route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(30000);
    async function requireLogin() {
      await page.goto("/stellcad");
      const url = new URL(page.url());
      assert.equal(url.pathname, "/sign-in");
      assert.equal(url.searchParams.get("next"), "/stellcad");
    }
    await requireLogin();
    async function signIn() {
      await page.locator("input[type=email]").fill(STELLCAD_EMAIL);
      await page.locator("input[type=password]").fill(STELLCAD_PASSWORD);
      const login = page.waitForResponse(
        (r) =>
          r.url() === origin + "/api/v1/auth/login" &&
          r.request().method() === "POST",
      );
      await page.locator("button[type=submit]").click();
      assert.equal((await login).status(), 200);
      await page.waitForURL(origin + "/stellcad");
      await page.reload();
      await page.locator(".stellcad canvas").waitFor();
      assert.equal(
        (await (await context.request.get("/api/v1/auth/me")).json())
          .authenticated,
        true,
      );
    }
    await signIn();
    console.log("PASS member sign-in, redirect and reload");
    const output = page.locator(".stellcad output");
    const input = page.locator(".stellcad input[type=file]");
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    const records = [];
    const saves = origin + "/api/v1/stellcad/saves";
    async function persist(name) {
      if (name) await page.getByLabel("Proje adı").fill(name);
      const response = page.waitForResponse(
        (r) => r.url() === saves && r.request().method() === "POST",
      );
      await click(name ? "Projeyi kaydet" : "Sürümü kaydet");
      const r = await response;
      assert.equal(r.status(), 201);
      const item = await r.json();
      assert.ok(item.workflow?.method && item.workflow.rule);
      assert.equal(item.workflow.gate, "NEEDS_INPUT");
      assert.ok(item.workflow.flags.includes("unknown_critical_geometry"));
      await page
        .locator(".projects [role=status]")
        .getByText(/STELL.AI.*ORCHESTRA/)
        .waitFor();
      return item;
    }
    await page.locator("aside button").click();
    await click("Delik");
    const sample = await persist("Plaka " + Date.now());
    assert.equal(sample.steps.at(-1).hole, true);
    for (const format of ["step", "stl", "3mf"]) {
      await input.setInputFiles(join(STELLCAD_TEST_DIR, "plate." + format));
      await page
        .locator("aside")
        .getByText("plate." + format)
        .waitFor();
      assert.equal(await output.textContent(), "3200.000 mm³");
      const expected = (format === "step" ? "3074.336" : "3074.387") + " mm³";
      await click("Önizle");
      await click("İptal");
      assert.equal(await output.textContent(), "3200.000 mm³");
      await click("Önizle");
      await click("Uygula");
      assert.equal(await output.textContent(), expected);
      const first = await persist("CAD " + format + " " + Date.now());
      assert.equal(first.history.length, 2);
      assert.match(first.history[1], /Hole/);
      records.push({ id: first.id, expected });
      if (format === "step") {
        await page.getByLabel("Malzeme").selectOption("Sert");
        const second = await persist();
        assert.equal(second.project, first.project);
        assert.equal(second.parent, first.id);
        assert.equal(second.revision, 2);
        records.push({ id: second.id, expected, material: "Sert" });
      }
      const download = page.waitForEvent("download");
      await click("İndir · " + format.toUpperCase());
      const file = await download;
      assert.equal(file.suggestedFilename(), "plate-stellcad." + format);
      await click("Örneğe dön");
      const bytes = await require("node:fs/promises").readFile(
        await file.path(),
      );
      await input.setInputFiles({
        name: file.suggestedFilename(),
        mimeType: "application/octet-stream",
        buffer: bytes,
      });
      await page.locator("aside").getByText(file.suggestedFilename()).waitFor();
      assert.equal(await output.textContent(), expected);
      console.log(
        "PASS",
        format,
        "preview, cancel, apply, download, reopen",
        expected,
      );
    }
    assert.ok((await context.request.post("/api/v1/auth/logout")).ok());
    await requireLogin();
    assert.equal((await context.request.get(saves)).status(), 401);
    await signIn();
    const picker = page.getByLabel("Kayıtlı projeler");
    async function reopen(id) {
      await picker.selectOption(id);
      await click("Kaydı aç");
      await page.locator(".projects [role=status]").waitFor();
      await page.waitForFunction(
        () => !document.querySelector(".projects select").disabled,
      );
    }
    await reopen(sample.id);
    await page.locator("aside").getByText(/Delik/).waitFor();
    await click("↶ Undo");
    assert.equal(await page.locator("aside p").count(), 1);
    await click("↷ Redo");
    assert.equal(await page.locator("aside p").count(), 2);
    for (const { id, expected, material } of records) {
      await reopen(id);
      assert.equal(await output.textContent(), expected);
      assert.equal(await page.locator("aside p").count(), 2);
      assert.match(await page.locator("aside").innerText(), /Hole/);
      if (material)
        assert.equal(await page.getByLabel("Malzeme").inputValue(), material);
    }
    console.log(
      "PASS STELL.AI, ORCHESTRA, saved sample, revisions and restored history after new login",
    );
    assert.ok((await context.request.post("/api/v1/auth/logout")).ok());
    await requireLogin();
    assert.deepEqual(errors, []);
    console.log("PASS logout and protected route");
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
