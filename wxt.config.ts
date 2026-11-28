import { defineConfig } from "wxt";

// The extension runs only on pages the user turns it on for: a toolbar click or the shortcut
// (activeTab), or sites they choose to always translate (an optional permission per site).
export default defineConfig({
  manifest: {
    name: "__MSG_extName__",
    description: "__MSG_extDescription__",
    default_locale: "en",
    permissions: ["storage", "unlimitedStorage", "activeTab", "scripting"],
    host_permissions: ["https://api.anthropic.com/*", "https://api.deepseek.com/*"],
    optional_host_permissions: ["http://*/*", "https://*/*"],
    commands: {
      toggle: { suggested_key: { default: "Alt+A" }, description: "Translate this page / show original" },
    },
  },
});
