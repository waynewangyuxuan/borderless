import type { TestKeyResult, WorkerMessage } from "@/lib/protocol";
import { DEFAULT_TRANSLATOR, LANGUAGES, keyOf, loadSettings, missingKey, updateSettings, type Provider } from "@/lib/settings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const lang = $<HTMLSelectElement>("lang");
const translator = $<HTMLInputElement>("translator");
const reviewer = $<HTMLInputElement>("reviewer");
const ready = $("ready");

const FIELD: Record<Provider, "deepseekKey" | "apiKey"> = { deepseek: "deepseekKey", claude: "apiKey" };

async function showReady() {
  ready.hidden = Boolean(missingKey(await loadSettings()));
}

/** A key field saves only after its key is verified. */
function keyField(provider: Provider, saved: string) {
  const input = $<HTMLInputElement>(`${provider}-key`);
  const button = $<HTMLButtonElement>(`${provider}-test`);
  const status = $(`${provider}-status`);
  const say = (text: string, kind: "ok" | "bad" | "" = "") => {
    status.textContent = text;
    status.className = `status ${kind}`;
  };
  const verify = async () => {
    const apiKey = input.value.trim();
    if (!apiKey) return say("");
    button.disabled = true;
    say("验证中…");
    const msg: WorkerMessage = { type: "test-key", provider, apiKey };
    const result: TestKeyResult = await browser.runtime.sendMessage(msg);
    button.disabled = false;
    if (!result.ok) return say(result.message, "bad");
    await updateSettings({ [FIELD[provider]]: apiKey });
    say("Key 可用，已保存", "ok");
    await showReady();
  };
  input.value = saved;
  if (saved) say("已保存", "ok");
  button.addEventListener("click", verify);
  input.addEventListener("keydown", (e) => e.key === "Enter" && verify());
}

async function init() {
  const s = await loadSettings();
  keyField("deepseek", keyOf(s, "deepseek"));
  keyField("claude", keyOf(s, "claude"));
  translator.value = s.translator;
  reviewer.value = s.reviewer;
  for (const l of LANGUAGES) lang.add(new Option(l.label, l.code));
  lang.value = s.target.code;
  await showReady();

  lang.addEventListener("change", () => updateSettings({ target: LANGUAGES.find((l) => l.code === lang.value)! }));
  translator.addEventListener("change", async () => {
    await updateSettings({ translator: translator.value.trim() || DEFAULT_TRANSLATOR });
    await showReady();
  });
  reviewer.addEventListener("change", () => updateSettings({ reviewer: reviewer.value.trim() }));
}

void init();
