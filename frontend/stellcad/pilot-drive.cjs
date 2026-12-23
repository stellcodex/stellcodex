// Disposable local pilot only. Never use a production session.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { chromium } = require("playwright-core");
const { STELLCAD_LOCAL_COOKIE, CHROMIUM_PATH, STELLCAD_PORT = "3010",
  STELLCAD_STEP, STELLCAD_VOLUME } = process.env;
assert(STELLCAD_LOCAL_COOKIE && CHROMIUM_PATH && /\.st(e)?p$/i.test(STELLCAD_STEP));
assert(Number(STELLCAD_VOLUME) > 0 && /^\d{1,5}$/.test(STELLCAD_PORT));
const origin = "http://127.0.0.1:" + STELLCAD_PORT;

async function run() {
  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const context = await browser.newContext({ baseURL: origin, serviceWorkers: "block" });
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === origin || !/^https?:$/.test(url.protocol)
        ? route.continue() : route.abort();
    });
    const cookies = JSON.parse(readFileSync(STELLCAD_LOCAL_COOKIE, "utf8"));
    await context.addCookies(Object.entries(cookies).map(([name, value]) =>
      ({ name, value, url: origin, httpOnly: true })));
    const page = await context.newPage();
    await page.goto("/projects");
    await page.locator('aside nav a[href="/stellcad"]').waitFor();
    const drive = await page.request.get("/api/v1/drive", { maxRedirects: 0 });
    assert.equal(drive.status(), 200);
    const files = (await drive.json()).items.filter(f => f.name === STELLCAD_STEP && f.kind === "file");
    assert(files.length, "Diskim’de STEP dosyası bulunamadı");
    await page.goto("/projects/" + encodeURIComponent(files[0].parent));
    await page.locator("[title=" + JSON.stringify(STELLCAD_STEP) + "]").first().click();
    const click = text => page.getByText(text, { exact: true }).first().click();
    await click("STELLCAD’de aç");
    await page.waitForURL("**/stellcad?drive=*");
    const volume = () => page.locator(".stellcad")
      .getByText(STELLCAD_VOLUME + " mm³", { exact: true }).waitFor();
    const name = "Diskim-" + Date.now();
    async function save(action) {
      const response = page.waitForResponse(r => r.url().endsWith("/stellcad/saves") &&
        r.request().method() === "POST");
      await action();
      const result = await response;
      assert.equal(result.status(), 201);
      const item = await result.json();
      console.log("Kayıt", item.revision, item.workflow?.gate ?? "Eşitleme bekliyor");
      return item;
    }
    async function reopen(item) {
      await page.goto("/stellcad");
      await page.getByLabel("Kayıtlı projeler").selectOption(item.id);
      await click("Kaydı aç");
      await page.locator(".projects strong").filter({hasText: name}).waitFor();
      await volume();
    }
    await volume();
    await page.getByLabel("Proje adı").fill(name);
    const first = await save(() => click("Projeyi kaydet"));
    await reopen(first);
    const material = page.getByLabel("Malzeme");
    const next = await material.inputValue() === "Esnek" ? "Rijit" : "Esnek";
    const second = await save(() => material.selectOption(next));
    assert.equal(second.parent, first.id);
    assert.equal(second.revision, 2);
    await reopen(second);
    assert.equal(await material.inputValue(), next);
    console.log("Diskim, hacim, yeniden açma ve otomatik kayıt başarılı");
    for (const item of [first, second]) {
      assert(item.workflow?.rule, "STELL.AI kural sürümü alınamadı");
      assert.equal(item.workflow.state, "S4");
      assert.equal(item.workflow.gate, "NEEDS_INPUT");
    }
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
