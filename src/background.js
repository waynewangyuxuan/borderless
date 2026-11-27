import { loadSettings } from "./settings.js";
import { translate } from "./engines.js";

// Clicking the icon (or Alt+A) toggles translation on the current tab.
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ["src/content.css"] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["src/content.js"] });
    await chrome.tabs.sendMessage(tab.id, { type: "toggle" });
  } catch (err) {
    // chrome:// pages, the Web Store, etc. can't be scripted.
    console.warn("MyTranslator: cannot run on this page", err);
  }
});

// Survives only while the worker is alive; enough to avoid re-paying for a
// page toggled off and on again.
const cache = new Map();

async function translateWithCache(texts) {
  const settings = await loadSettings();
  const prefix = `${settings.engine}|${settings.models[settings.engine]}|${settings.targetLang}|`;
  const missing = [...new Set(texts.filter((t) => !cache.has(prefix + t)))];
  if (missing.length) {
    const out = await translate(missing, settings);
    missing.forEach((t, i) => cache.set(prefix + t, out[i]));
  }
  return texts.map((t) => cache.get(prefix + t));
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== "translate") return false;
  translateWithCache(msg.texts)
    .then((translations) => sendResponse({ translations }))
    .catch((err) => sendResponse({ error: String(err.message || err) }));
  return true; // keep the channel open for the async reply
});
