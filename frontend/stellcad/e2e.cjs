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
    for (const format of ["step", "stl", "glb", "3mf"]) {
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
    async function autoApply(parent) {
      const response = page.waitForResponse(
        (r) => r.url() === saves && r.request().method() === "POST",
      );
      await click("Uygula");
      const r = await response;
      assert.equal(r.status(), 201);
      const saved = await r.json();
      assert.equal(saved.parent, parent);
      await page
        .locator(".projects strong")
        .filter({ hasText: "Kaydedildi" })
        .waitFor();
      return saved;
    }
    async function edit(size) {
      await click("2. işlemi düzenle");
      await page.getByLabel("Yeni ölçü (mm)").fill(String(size));
      await click("Yeniden çalıştır");
    }
    await page
      .getByLabel("İşlem", { exact: true })
      .selectOption("intersection");
    await page.locator(".stellcad section input[type=number]").fill("12");
    await click("Önizle");
    const ring = await autoApply(records.at(-1).id);
    assert.equal(ring.revision, 2);
    assert.deepEqual(
      ring.features.map((f) => f.size),
      [4, 12],
    );
    await page.reload();
    await reopen(ring.id);
    const previous = await output.textContent();
    await edit(14);
    await page.getByRole("alert").filter({ hasText: "2. komut" }).waitFor();
    assert.equal(await output.textContent(), previous);
    await edit(6);
    await click("İptal");
    assert.equal(await output.textContent(), previous);
    await edit(6);
    const edited = await autoApply(ring.id);
    assert.equal(edited.revision, 3);
    assert.deepEqual(
      edited.features.map((f) => f.size),
      [6, 12],
    );
    assert.ok(Math.abs(edited.volume - 270 * Math.PI) < 0.4);
    await page.reload();
    await reopen(edited.id);
    assert.equal(await output.textContent(), edited.volume.toFixed(3) + " mm³");
    assert.match(await page.locator("aside").innerText(), /Hole · 6 mm/);
    await reopen(ring.id);
    assert.equal(await output.textContent(), previous);
    // A stale parent must not overwrite the later revision.
    const material = page.getByLabel("Malzeme");
    const post = (r) => r.url() === saves && r.request().method() === "POST";
    const conflict = page.waitForResponse(post);
    await material.selectOption("Esnek");
    assert.equal((await conflict).status(), 409);
    await page.getByText(/Kayıt başarısız/).waitFor();
    let guards = 0;
    const dismiss = async (dialog) => {
      guards++;
      await dialog.dismiss();
    };
    page.on("dialog", dismiss);
    await click("Örneğe dön");
    await input.setInputFiles(join(STELLCAD_TEST_DIR, "plate.step"));
    await click("Kaydı aç");
    assert.equal(guards, 3);
    page.off("dialog", dismiss);
    assert.equal(await output.textContent(), previous);
    await material.selectOption(ring.material);
    await reopen(edited.id);
    await context.setOffline(true);
    const offlineValue = edited.material === "Sert" ? "Rijit" : "Sert";
    await material.selectOption(offlineValue);
    await page.getByText(/Kayıt başarısız/).waitFor();
    await context.setOffline(false);
    assert.equal(await material.inputValue(), offlineValue);
    const requests = [];
    const count = (r) => {
      if (post(r)) requests.push(r);
    };
    page.on("response", count);
    const latestSave = page.waitForResponse(post);
    for (const value of ["Esnek", "Sert", "Esnek"])
      await material.selectOption(value);
    const recovered = await (await latestSave).json();
    assert.equal(recovered.parent, edited.id);
    assert.equal(recovered.material, "Esnek");
    await page.waitForTimeout(2300);
    page.off("response", count);
    assert.equal(requests.length, 1);
    console.log(
      "PASS stale parent, replacement guards, offline and rapid edits",
    );
    await reopen(sample.id);
    await edit(10);
    const newSample = await autoApply(sample.id);
    assert.equal(newSample.steps.at(-1).diameter, 10);
    await page.waitForTimeout(2400);
    const latest = await (await context.request.get(saves)).json();
    assert.equal(latest[0].id, newSample.id);
    console.log(
      "PASS autosave, reload, parametric replay, errors, cancel and revision isolation",
    );
    await input.setInputFiles(join(STELLCAD_TEST_DIR, "plate.step"));
    await page.locator("aside").getByText("plate.step").waitFor();
    const canvas = page.locator(".stellcad canvas");
    const box = await canvas.boundingBox();
    const operation = page.getByLabel("İşlem", { exact: true });
    await page.waitForTimeout(800);
    for (const dx of [0, 0.04, -0.04, 0.08]) {
      await canvas.click({
        position: { x: box.width * (0.5 + dx), y: box.height * 0.5 },
      });
      if ((await operation.inputValue()) === "Pull") break;
    }
    assert.equal(await operation.inputValue(), "Pull");
    await page.getByLabel("İşlem ölçüsü (mm)").fill("2");
    await click("Önizle");
    await click("Uygula");
    const pulled = await persist("Yüz " + Date.now());
    assert.match(pulled.features[0].target, /^face\/plane\//);
    assert.ok(pulled.volume > 3200);
    await page.reload();
    await reopen(pulled.id);
    await edit(3);
    const revised = await autoApply(pulled.id);
    assert.ok(
      Math.abs(revised.volume - 3200 - 1.5 * (pulled.volume - 3200)) < 0.001,
    );
    console.log(
      "PASS STEP face pick, pull, restore, replay",
      pulled.volume,
      revised.volume,
    );
    if (require("node:fs").existsSync(join(STELLCAD_TEST_DIR, "plate.igs"))) {
      await input.setInputFiles(join(STELLCAD_TEST_DIR, "plate.igs"));
      await click("Yeni belgeyi aç");
      assert.equal(await output.textContent(), "3200.000 mm³");
      const guard = page.waitForEvent("dialog").then((d) => d.dismiss());
      await click("Örneğe dön");
      await guard;
      await page.locator("aside").getByText("plate.igs.stl").waitFor();
      await persist("IGES " + Date.now());
      console.log("PASS IGES tessellation");
    }
    await click("Çiz");
    await click("3D önizle");
    await click("Yeni belgeyi aç");
    assert.equal(await output.textContent(), "3200.000 mm³");
    const sk = await persist("Profil " + Date.now());
    assert.equal(sk.features[0].action, "Sketch");
    await page.reload();
    await reopen(sk.id);
    await edit(12);
    const sk2 = await autoApply(sk.id);
    assert.ok(Math.abs(sk2.volume - 3840) < 0.001);
    console.log("PASS Sketch replay", sk2.volume);
    await input.setInputFiles(join(STELLCAD_TEST_DIR, "pair.step"));
    const partButton = (i) =>
      page.getByRole("button", { name: "[S] Gövde " + i, exact: true });
    await partButton(2).waitFor();
    assert.equal(await output.textContent(), "6400.000 mm³");
    assert.ok(
      await page
        .getByRole("button", { name: "Önizle", exact: true })
        .isDisabled(),
    );
    await click("Gövde 1 gizle");
    assert.ok(await partButton(1).isDisabled());
    await page.waitForTimeout(700);
    const frame = await canvas.boundingBox();
    let point;
    for (const dx of [0.18, 0.24, 0.12, 0.3, 0.06]) {
      for (const dy of [0.1, 0.04, 0.16, 0, -0.08]) {
        const pos = {
          x: frame.width * (0.5 + dx),
          y: frame.height * (0.5 + dy),
        };
        await canvas.click({ position: pos });
        if ((await partButton(2).getAttribute("aria-pressed")) === "true") {
          point = pos;
          break;
        }
      }
      if (point) break;
    }
    assert.ok(point, "visible STEP solid must be pickable");
    await click("Gövde 2 gizle");
    await canvas.click({ position: point });
    assert.equal(await partButton(2).getAttribute("aria-pressed"), "false");
    await click("Gövde 2 göster");
    await click("[S] Gövde 2");
    await page.getByLabel("İşlem ölçüsü (mm)").fill("4");
    await click("Önizle");
    await click("Uygula");
    assert.ok(await partButton(1).isDisabled());
    assert.equal(await partButton(1).getAttribute("title"), "3200.000 mm³");
    assert.equal(await partButton(2).getAttribute("title"), "3074.336 mm³");
    const pair = await persist("İki katı " + Date.now());
    assert.equal(pair.features[0].solid, 1);
    await page.reload();
    await reopen(pair.id);
    await edit(6);
    const pairEdit = await autoApply(pair.id);
    assert.ok(Math.abs(pairEdit.volume - (6400 - 90 * Math.PI)) < 0.001);
    assert.equal(await partButton(1).getAttribute("title"), "3200.000 mm³");
    assert.equal(await partButton(2).getAttribute("title"), "2917.257 mm³");
    console.log("PASS multi-solid STEP pick, hide, isolate, save and replay");
    assert.deepEqual(pairEdit.view, { count: 2, active: 1, hidden: [0] });
    for (const [filename, count] of [
      ["dm1-oc-214.stp", 7],
      ["as1-tu-203.stp", 18],
    ]) {
      const path = join(
        __dirname,
        "../node_modules/occt-import-js/test/testfiles/cax-if",
        filename,
      );
      await input.setInputFiles(path);
      await partButton(count).waitFor();
      assert.equal(await page.locator(".solid-row").count(), count);
      const volume = await output.textContent();
      await click("Gövde 1 gizle");
      await click("[S] Gövde " + count);
      const initial = await persist("CAx-IF " + filename + " " + Date.now());
      assert.deepEqual(initial.view, { count, active: count - 1, hidden: [0] });
      const savedView = page.waitForResponse(post);
      await click("Gövde " + count + " gizle");
      await click("[S] Gövde 2");
      const response = await savedView;
      assert.equal(response.status(), 201);
      const latest = await response.json();
      assert.equal(latest.parent, initial.id);
      assert.deepEqual(latest.view, {
        count,
        active: 1,
        hidden: [0, count - 1],
      });
      assert.equal(latest.volume, initial.volume);
      assert.deepEqual(latest.history, initial.history);
      assert.deepEqual(
        await (
          await context.request.get(saves + "/" + latest.id + "/content")
        ).body(),
        require("node:fs").readFileSync(path),
      );
      await page
        .locator(".projects strong")
        .filter({ hasText: "Kaydedildi" })
        .waitFor();
      assert.ok((await context.request.post("/api/v1/auth/logout")).ok());
      await requireLogin();
      await signIn();
      await reopen(latest.id);
      assert.equal(await output.textContent(), volume);
      assert.ok(await partButton(1).isDisabled());
      assert.ok(await partButton(count).isDisabled());
      assert.equal(await partButton(2).getAttribute("aria-pressed"), "true");
      await reopen(initial.id);
      assert.ok(await partButton(1).isDisabled());
      assert.equal(
        await partButton(count).getAttribute("aria-pressed"),
        "true",
      );
      assert.equal(await partButton(2).getAttribute("aria-pressed"), "false");
      const tree = page.locator(".assembly-tree");
      const outline = async () => tree.locator("summary").allTextContents();
      const identities = async () =>
        tree
          .locator("[data-occurrence]")
          .evaluateAll((rows) => rows.map((row) => row.dataset.occurrence));
      const beforeNames = await outline(),
        beforeIds = await identities();
      assert.ok(beforeNames.some((s) => s.includes("nut-bolt-assembly")));
      assert.ok(
        beforeNames[0].includes(count === 7 ? "l-bracket assembly" : "as1"),
      );
      assert.equal(new Set(beforeIds).size, count);
      await reopen(latest.id);
      await click("Gövde " + count + " göster");
      await page.getByLabel("İşlem ölçüsü (mm)").fill("3");
      await click("Önizle");
      const editedAssembly = await autoApply(latest.id);
      assert.ok(editedAssembly.volume < initial.volume);
      assert.equal(editedAssembly.features[0].occurrence, beforeIds[count - 1]);
      assert.deepEqual(await identities(), beforeIds);
      assert.deepEqual(await outline(), beforeNames);
      const downloaded = page.waitForEvent("download");
      await click("İndir · STEP");
      const exported = await downloaded;
      const bytes = await require("node:fs/promises").readFile(
        await exported.path(),
      );
      assert.ok(bytes.includes(Buffer.from("AP242")));
      const transfer = page.waitForEvent("dialog").then(async (dialog) => {
        assert.match(dialog.message(), /Montaj kimlikleri/);
        await dialog.accept();
      });
      await input.setInputFiles({
        name: "revision-" + count + ".step",
        mimeType: "application/octet-stream",
        buffer: bytes,
      });
      await transfer;
      await page
        .locator("aside")
        .getByText("revision-" + count + ".step")
        .waitFor();
      assert.deepEqual(await identities(), beforeIds);
      assert.deepEqual(await outline(), beforeNames);
      assert.ok(await partButton(1).isDisabled());
      assert.equal(
        await partButton(count).getAttribute("aria-pressed"),
        "true",
      );
      const copied = await persist("AP242 " + count + " " + Date.now());
      assert.deepEqual(copied.view, editedAssembly.view);
      await page.reload();
      await reopen(copied.id);
      assert.deepEqual(await identities(), beforeIds);
      assert.deepEqual(await outline(), beforeNames);
      console.log(
        "PASS AP242 hierarchy, IDs and view transfer",
        filename,
        beforeIds.length,
      );
      console.log(
        "PASS CAx-IF",
        filename,
        count,
        "solids",
        volume,
        "view autosave, bytes, re-login and old revision",
      );
    }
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
