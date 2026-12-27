export const vendors = [
  "github",
  "vercel",
  "render",
  "neon",
  "aws",
  "cloudflare",
  "kaggle",
  "huggingface",
] as const;
export type Vendor = (typeof vendors)[number];
export const infra: Record<Vendor, [string, string, string]> = {
  github: [
    "GitHub",
    "https://github.com/settings/personal-access-tokens",
    "Kullanıcı ve API istek hakkı",
  ],
  vercel: ["Vercel", "https://vercel.com/account/tokens", "Kullanıcı bilgisi"],
  render: [
    "Render",
    "https://dashboard.render.com/u/settings",
    "Hesap bilgisi",
  ],
  neon: [
    "Neon",
    "https://console.neon.tech/app/settings/api-keys",
    "Kullanıcı bilgisi",
  ],
  aws: [
    "AWS",
    "https://console.aws.amazon.com/iam/",
    "Yalnızca STS hesap doğrulaması. Kök anahtarı kullanmayın.",
  ],
  cloudflare: [
    "Cloudflare",
    "https://dash.cloudflare.com/profile/api-tokens",
    "Kullanıcı API belirteci doğrulaması",
  ],
  kaggle: [
    "Kaggle",
    "https://www.kaggle.com/settings",
    "KGAT erişim belirteci",
  ],
  huggingface: [
    "Hugging Face",
    "https://huggingface.co/settings/tokens",
    "Salt okunur kullanıcı belirteci",
  ],
};
export type Measurement = { label: string; at: number; failed?: number };
