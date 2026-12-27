import { detectTask, type Task } from "./routing";
export type ConversationMessage = { role: "user" | "assistant"; content: string };
export type ConversationResult = { answer: string; suggestions: string[] };
// No model call is needed for routing a short continuation to the prior task.
export function conversationTask(messages: unknown[]): Task {
  const users=messages.filter((m):m is ConversationMessage=>!!m&&typeof m==="object"&&"role" in m&&m.role==="user"&&"content" in m&&typeof m.content==="string");
  const last=users.at(-1)?.content??"";
  const task=detectTask(last);
  if(task!=="general")return task;
  if(last.length<=150 && /^(?:evet|hayır|hayir|tamam|olur|peki|devam|bunu|şunu|sunu|aynı|ayni|daha|örnek|ornek|nasıl|nasil|neden|sonraki|2\b|3\b)/iu.test(last.trim())) {
    for(const previous of users.slice(-4,-1).reverse()) {
      const prior=detectTask(previous.content);
      if(prior!=="general")return prior;
    }
  }
  return task;
}
export function safeSuggestions(value: unknown): string[] {
  if(!Array.isArray(value))return [];
  return [...new Set(value.filter((s):s is string=>typeof s==="string").map(s=>s.trim()).filter(s=>s.length>=3&&s.length<=140&&!/[\r\n\x00-\x1f]/.test(s)))].slice(0,3);
}
const fallbacks: Record<Task,string[]> = {
  general:["Bir örnekle açıkla","Bir sonraki adım ne olabilir?","Alternatifleri karşılaştır"],
  code:["Kodun nasıl çalıştığını açıkla","Test planı hazırla","Hata risklerini incele"],
  analysis:["Bulguları özetle","Alternatif çözümleri karşılaştır","Bir uygulama planı çıkar"],
  writing:["Daha kısa hale getir","Daha profesyonel bir sürüm hazırla","Alternatif bir metin öner"],
  social:["Alternatif bir paylaşım hazırla","Kısa bir başlık öner","Yayın planı hazırla"],
  fast:["Biraz daha ayrıntı ver","Bir örnekle açıkla","Sonraki adımı öner"],
};
export function fallbackSuggestions(task:Task):string[]{return [...fallbacks[task]];}
export function parseConversationReply(raw:string,task:Task):ConversationResult {
  // A final, separate marker preserves free-form Markdown and code blocks.
  const match=raw.match(/(?:^|\n)STELL_FOLLOWUPS:\s*(\[[^\r\n]*\])\s*$/);
  if(!match)return {answer:raw,suggestions:fallbackSuggestions(task)};
  const answer=raw.slice(0,match.index).trimEnd();
  if(!answer.trim())return {answer:raw,suggestions:fallbackSuggestions(task)};
  try {
    const suggestions=safeSuggestions(JSON.parse(match[1]));
    return {answer,suggestions};
  } catch{return {answer,suggestions:fallbackSuggestions(task)};}
}
export function conversationInstructions(inventory?:{models:string[];tools:string[]}) {
  return [
    "Stell AI'nin konuşma ve karar katmanısın. Kullanıcıyla doğal, açık, bağlama uygun şekilde konuş; kullanıcının diline uy. Alt model kimliğini StellCodex markasıyla karıştırma: kendini Stell AI arayüzünün yardımcısı olarak tanıt, kullanılan sağlayıcı uygulamada ayrıca şeffafça gösterilir.",
    "Önce kullanıcının asıl hedefini anla. Yeterli bilgi varsa doğrudan yararlı cevap ver, gereksiz soru sorma. Önemli belirsizlik varsa en fazla iki kısa ve somut açıklayıcı soru sor; seçenekler sun. Kullanıcı bir karar verdiğinde bağlamı koruyup sonraki adımı öner. Varsayımları ve doğrulanmamış noktaları açıkla.",
    "Stell AI kayıtlı ve izinli sağlayıcıları görev, kota ve maliyete göre yönlendirir. Başka sağlayıcı kullandığını ancak gerçek yönlendirme sonucu doğrular; API anahtarı isteme. Araç çalıştırdığını, dosya değiştirdiğini, GitHub veya Drive'a bağlandığını gerçek araç sonucu olmadan iddia etme. Gerçek işlem istenirse Stell Agent modunu öner; kullanıcı onayı ve mevcut erişim yetkileri geçerlidir.",
    inventory ? "Mevcut model kayıtları: "+JSON.stringify(inventory.models)+". Mevcut araç bağlantıları (canlı yetki garantisi değildir): "+JSON.stringify(inventory.tools)+"." : "Kasa ve araç erişimlerini doğrulanmış durum olmadan varsayma.",
    "Yanıtın normal metin veya Markdown olsun. Yararlıysa yanıtın EN SON satırına STELL_FOLLOWUPS: [\"Kullanıcının sorabileceği kısa soru\",\"Bir sonraki adım\"] biçiminde en fazla 3 özgün, ilgili kullanıcı talebi ekle; her biri 140 karakterden kısa olsun. Yanıt sırasında kullanıcıyı yanıltma, önerileri otomatik çalıştırma. Öneri gerekmiyorsa STELL_FOLLOWUPS: [] yaz.",
  ].join("\n");
}
