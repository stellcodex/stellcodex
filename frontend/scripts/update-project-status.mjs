import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const target = new URL("../src/lib/admin/projectChanges.json", import.meta.url);
const root = fileURLToPath(new URL("../../", import.meta.url));
const summaries = {
  feat: ["Yenilik", "Yeni bir özellik eklendi."],
  fix: ["Düzeltme", "Bir uygulama hatası giderildi."],
  perf: ["Performans", "Performans iyileştirmesi yapıldı."],
  docs: ["Belge", "Proje belgeleri güncellendi."],
  refactor: ["Bakım", "Kod yapısı düzenlendi."],
  test: ["Test", "Otomatik kontroller güncellendi."],
  ci: ["Bakım", "Yayın kontrolleri güncellendi."],
  build: ["Bakım", "Derleme ayarları güncellendi."],
  chore: ["Bakım", "Proje bakımı yapıldı."],
  style: ["Bakım", "Kod biçimi düzenlendi."],
  revert: ["Geri alma", "Önceki bir değişiklik geri alındı."],
};

// Editorial summaries only. Never publish Git subjects, bodies, names or branch paths.
const reviewed = {
  214: ["Düzeltme", "Belge alıntıları sohbetle sınırlandı. Montaj katmanları parça yüksekliğine göre hesaplanıyor."],
  212: ["Yenilik", "Sohbette yerel belgeleri arayıp seçtiğiniz bölümü taslağa ekleyebilirsiniz."],
  211: ["Performans", "CAD parça seçimi için hızlandırma ve yerel denetim araçları eklendi."],
  210: ["Yenilik", "STEP montaj örnekleri webde önizlenebiliyor. Sohbet sürekliliği geliştirildi."],
  209: ["Yenilik", "Yeni sahip sohbetlerinde AWS modeli varsayılan oldu."],
  208: ["Yenilik", "Yönetim paneline yardım ve isteğe bağlı WhatsApp kanalları eklendi."],
};

function parse(line) {
  const [sha, date, subject] = line.split("\x1f");
  if (!/^[0-9a-f]{40,64}$/.test(sha) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !subject) return;
  const pr = subject.match(/^Merge pull request #(\d{1,10})\b/)?.[1]
    ?? subject.match(/\(#(\d{1,10})\)$/)?.[1];
  const kind = subject.match(/^([a-z]+)(?:\([^)]*\))?!?:\s+/)?.[1];
  const conventional = Object.hasOwn(summaries, kind) ? summaries[kind] : undefined;
  if (!pr && !conventional) return;
  const [type, plain_summary] = reviewed[pr] ?? conventional
    ?? ["Birleştirme", "İncelenen değişiklikler proje dalına alındı."];
  return {version: pr ? "#" + pr : sha.slice(0, 8), date, type, plain_summary, commit_ref: sha};
}

function update() {
  let history;
  try {
    history = execFileSync("git", ["--no-lazy-fetch", "log", "--no-show-signature",
      "-100", "--format=%H%x1f%cs%x1f%s", "HEAD"], {
      cwd: root, encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    console.info("Git geçmişi alınamadı. Kayıtlı yenilikler korunuyor.");
    return;
  }
  const recent = history.split(/\r?\n/).map(parse).filter(Boolean);
  if (!recent.length) return;
  let saved = [];
  try {
    saved = JSON.parse(readFileSync(target, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const rows = new Map();
  // A shallow checkout may contain just one merge. Retain earlier reviewed entries.
  for (const row of [...recent, ...saved]) {
    if (rows.size >= 10) break;
    if (!rows.has(row.version)) rows.set(row.version, row);
  }
  writeFileSync(target, JSON.stringify([...rows.values()], null, 2) + "\n");
  console.info("Güncel yenilik sayısı", rows.size);
}

update();
