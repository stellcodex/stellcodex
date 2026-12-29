export const labels = {
  web: "Uygulama sohbeti",
  whatsapp: "WhatsApp yanıtları",
  outbound: "Dış konuşma başlatma",
  help: "Site kullanımı",
  tasks: "Görevler",
  guide: "Talimatlar",
  production: "İmalat rehberi",
  general: "Genel bilgi",
};
export type Right = keyof typeof labels;
export type Person = {
  id: string;
  name: string;
  user: string;
  phone: string;
  rights: Right[];
  consent: boolean;
};
export type Item = {
  person: string;
  time: number;
  channel: string;
  text: string;
  reply: string;
};
export type State = {
  people: Person[];
  messages: Item[];
  version: string;
  ready: boolean;
  inviteReady: boolean;
};
export const topics: Partial<Record<Right, string>> = {
  help: "Çalışma alanında Projeler bölümünden projenizi seçin. Dosyalar bölümünde erişiminiz olan belgeleri açabilirsiniz.",
  tasks:
    "İşe başlamadan sorumluyu, teslim tarihini ve beklenen çıktıyı doğrulayın. Bu sohbet görev kayıtlarını değiştiremez.",
  guide:
    "İlgili projenin onaylı güncel revizyonunu kontrol edin. Talimatlar çelişiyorsa sorumludan onay alın.",
  production:
    "Çevrim süresi için parça geometrisi, malzeme, kalıp ve makine verisi gerekir. Eksik veriyle kesin süre vermeyin.",
  general: "Ölçü dönüşümü • 1 mm = 1000 µm. Örneğin 0,08 mm = 80 µm.",
};
export function answer(p: Person, channel: "web" | "whatsapp", text: string) {
  if (!p.rights.includes(channel)) return null;
  const allowed = p.rights.filter((k) => Object.hasOwn(topics, k));
  const k = allowed.find((k) =>
    text.toLocaleLowerCase("tr").includes(labels[k].toLocaleLowerCase("tr")),
  );
  return k
    ? topics[k]
    : allowed.length
      ? "Konular • " + allowed.map((k) => labels[k]).join(" · ")
      : "Bu hesap için konu izni bulunmuyor.";
}
