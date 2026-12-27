export type Entry = {
  id: string;
  source: string;
  author: string;
  text: string;
  time: string;
  link?: string;
  topic?: string;
};
export type Monitor = {
  approvedAt?: number;
  enabled: boolean;
  terms: string[];
  sources: ("youtube" | "x")[];
  rows: Entry[];
  last?: number;
  error?: string;
  cursor?: number;
};
export type Interaction = Entry & {
  account: string;
  page?: string;
  private?: boolean;
  answer?: string;
  read?: boolean;
  priority?: boolean;
  archived?: boolean;
  answeredAt?: number;
};
export function sentiment(text: string) {
  const words = text.toLocaleLowerCase("tr-TR").split(/[^\p{L}]+/u);
  let score = 0;
  words.forEach((word, i) => {
    const point =
      /^(harika|mükemmel|muhteşem|iyi|güzel|seviyorum|başarılı|memnun|teşekkürler|tavsiye|great|love|excellent|good|amazing|thanks)$/.test(
        word,
      )
        ? 1
        : /^(şikayet|şikâyet|kötü|berbat|hata|sorun|yavaş|pahalı|pişman|bozuk|rezalet|bad|hate|terrible|broken|awful|disappointed)$/.test(
              word,
            )
          ? -1
          : 0;
    score +=
      words[i + 1] === "değil" || words[i - 1] === "not" ? -point : point;
  });
  return score > 0 ? "Olumlu" : score < 0 ? "Olumsuz" : "Belirsiz";
}
export function suggestion(text: string) {
  if (sentiment(text) === "Olumsuz")
    return "Deneyiminizi paylaştığınız için teşekkürler. Yardımcı olabilmemiz için kişisel bilgi paylaşmadan sorunu biraz daha anlatabilir misiniz?";
  if (/fiyat|ücret|teklif|ne kadar/i.test(text))
    return "Merhaba, hangi ürün veya hizmetle ilgilendiğinizi belirtir misiniz?";
  if (sentiment(text) === "Olumlu")
    return "Güzel yorumunuz için çok teşekkür ederiz!";
  return "Merhaba, bize ulaştığınız için teşekkürler. Nasıl yardımcı olabiliriz?";
}
