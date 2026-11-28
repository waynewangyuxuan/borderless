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

export const DEFAULT_TRANSLATOR = "claude-haiku-5-5";
export const DEFAULT_REVIEWER = "claude-opus-5-5";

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
