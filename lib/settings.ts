export interface TargetLanguage {
  code: string;
  name: string;
  label: string;
}

export const LANGUAGES: TargetLanguage[] = [
  { code: "zh-CN", name: "Simplified Chinese", label: "简体中文" },
  { code: "zh-TW", name: "Traditional Chinese", label: "繁體中文" },
  { code: "ja", name: "Japanese", label: "日本語" },
  { code: "ko", name: "Korean", label: "한국어" },
  { code: "en", name: "English", label: "English" },
];

export interface Settings {
  apiKey: string;
  deepseekKey: string;
  translator: string;
  reviewer: string;
  target: TargetLanguage;
  autoSites: string[];
}

export const DEFAULT_TRANSLATOR = "deepseek-flash";
// Review is opt-in: it costs about ten times the translation and mostly fixes
// wording, not term choices.
export const DEFAULT_REVIEWER = "";

export type Provider = "deepseek" | "claude";

export const PROVIDER_NAMES: Record<Provider, string> = { deepseek: "DeepSeek", claude: "Claude" };

export function providerOf(model: string): Provider {
  return model.startsWith("deepseek") ? "deepseek" : "claude";
}

export function keyOf(settings: Settings, provider: Provider): string {
  return provider === "deepseek" ? settings.deepseekKey : settings.apiKey;
}

/** The provider whose key the translator needs but does not have. */
export function missingKey(settings: Settings): Provider | null {
  const provider = providerOf(settings.translator);
  return keyOf(settings, provider) ? null : provider;
}

/** Review runs only on Claude, and only when a Claude key is there. */
export function reviews(settings: Settings): boolean {
  return Boolean(settings.reviewer) && providerOf(settings.reviewer) === "claude" && Boolean(settings.apiKey);
}

const DEFAULTS: Settings = {
  apiKey: "",
  deepseekKey: "",
  translator: DEFAULT_TRANSLATOR,
  reviewer: DEFAULT_REVIEWER,
  target: LANGUAGES[0]!,
  autoSites: [],
};

export async function loadSettings(): Promise<Settings> {
  const { settings } = await browser.storage.local.get("settings");
  return { ...DEFAULTS, ...(settings as Partial<Settings> | undefined) };
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await loadSettings()), ...patch };
  await browser.storage.local.set({ settings: next });
  return next;
}
