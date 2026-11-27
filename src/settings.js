// Settings shared by the background worker and the options page.

export const ENGINES = {
  claude: { label: "Claude", defaultModel: "claude-opus-5-5" },
  openai: { label: "OpenAI", defaultModel: "gpt-5-mini", baseUrl: "https://api.openai.com/v1" },
  deepseek: { label: "DeepSeek", defaultModel: "deepseek-chat", baseUrl: "https://api.deepseek.com/v1" },
};

export const DEFAULTS = {
  engine: "claude",
  targetLang: "Simplified Chinese",
  keys: { claude: "", openai: "", deepseek: "" },
  models: {
    claude: ENGINES.claude.defaultModel,
    openai: ENGINES.openai.defaultModel,
    deepseek: ENGINES.deepseek.defaultModel,
  },
};

export async function loadSettings() {
  const stored = await chrome.storage.local.get("settings");
  const s = stored.settings || {};
  return {
    ...DEFAULTS,
    ...s,
    keys: { ...DEFAULTS.keys, ...(s.keys || {}) },
    models: { ...DEFAULTS.models, ...(s.models || {}) },
  };
}

export async function saveSettings(settings) {
  await chrome.storage.local.set({ settings });
}
