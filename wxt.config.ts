import { defineConfig } from "wxt";

export default defineConfig({
  manifest: {
    name: "MyTranslator",
    description: "Read any page in your language, in place, translated by Claude.",
    permissions: ["storage", "unlimitedStorage", "activeTab"],
    host_permissions: ["https://api.anthropic.com/*", "https://api.deepseek.com/*"],
    commands: {
      toggle: { suggested_key: { default: "Alt+A" }, description: "Translate this page / show original" },
    },
  },
});
