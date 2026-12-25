export const services = {
  openai: ["OpenAI", "https://platform.openai.com/api-keys", "gpt-4.1-mini"],
  anthropic: [
    "Claude",
    "https://console.anthropic.com/settings/keys",
    "claude-sonnet-4-6",
  ],
  gemini: ["Gemini", "https://aistudio.google.com/apikey", "gemini-2.5-flash"],
  deepseek: [
    "DeepSeek",
    "https://platform.deepseek.com/api_keys",
    "deepseek-chat",
  ],
  mistral: [
    "Mistral",
    "https://console.mistral.ai/api-keys",
    "mistral-small-latest",
  ],
  groq: ["Groq", "https://console.groq.com/keys", "llama-3.3-70b-versatile"],
  openrouter: [
    "OpenRouter",
    "https://openrouter.ai/settings/keys",
    "openai/gpt-4.1-mini",
  ],
  qwen: [
    "Alibaba Qwen (Singapur)",
    "https://modelstudio.console.alibabacloud.com/",
    "qwen-plus",
  ],
  xai: ["xAI", "https://console.x.ai/", "grok-4"],
} as const;
export type Service = keyof typeof services;
export const ids = Object.keys(services) as Service[];
export type Message = { role: "user" | "assistant"; content: string };
