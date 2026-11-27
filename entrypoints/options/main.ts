import type { TestKeyResult, WorkerMessage } from "@/lib/protocol";
import { DEFAULT_MODEL, LANGUAGES, loadSettings, updateSettings } from "@/lib/settings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const key = $<HTMLInputElement>("key");
const test = $<HTMLButtonElement>("test");
const status = $("key-status");
const lang = $<HTMLSelectElement>("lang");
const model = $<HTMLInputElement>("model");
const ready = $("ready");

function say(text: string, kind: "ok" | "bad" | "" = "") {
  status.textContent = text;
  status.className = `status ${kind}`;
}

async function verify() {
  const apiKey = key.value.trim();
  if (!apiKey) return say("");
  test.disabled = true;
  say("验证中…");
  const msg: WorkerMessage = { type: "test-key", apiKey, model: model.value.trim() || DEFAULT_MODEL };
  const result: TestKeyResult = await browser.runtime.sendMessage(msg);
  test.disabled = false;
  if (result.ok) {
    await updateSettings({ apiKey });
    say("Key 可用，已保存", "ok");
    ready.hidden = false;
  } else {
    say(result.message, "bad");
  }
}

async function init() {
  const s = await loadSettings();
  key.value = s.apiKey;
  model.value = s.model;
  for (const l of LANGUAGES) lang.add(new Option(l.label, l.code));
  lang.value = s.target.code;
  ready.hidden = !s.apiKey;
  if (s.apiKey) say("已保存", "ok");

  test.addEventListener("click", verify);
  key.addEventListener("keydown", (e) => e.key === "Enter" && verify());
  lang.addEventListener("change", () => updateSettings({ target: LANGUAGES.find((l) => l.code === lang.value)! }));
  model.addEventListener("change", () => updateSettings({ model: model.value.trim() || DEFAULT_MODEL }));
}

void init();
