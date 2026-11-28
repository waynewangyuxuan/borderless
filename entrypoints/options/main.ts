import { icon, type IconName } from "@/lib/icons";
import type { TestKeyResult, WorkerMessage } from "@/lib/protocol";
import { DEFAULT_TRANSLATOR, LANGUAGES, keyOf, loadSettings, updateSettings, type Provider } from "@/lib/settings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const lang = $<HTMLSelectElement>("lang");
const translator = $<HTMLInputElement>("translator");
const reviewer = $<HTMLInputElement>("reviewer");

const FIELD: Record<Provider, "deepseekKey" | "apiKey"> = { deepseek: "deepseekKey", claude: "apiKey" };

/** A key field saves only after its key is verified. */
function keyField(provider: Provider, saved: string) {
  const input = $<HTMLInputElement>(`${provider}-key`);
  const button = $<HTMLButtonElement>(`${provider}-test`);
  const status = $(`${provider}-status`);
  const say = (text: string, kind: "ok" | "bad" | "" = "", glyph?: IconName) => {
    status.innerHTML = glyph ? icon(glyph, 14) : "";
    status.append(text);
    status.className = `status ${kind}`;
  };
  const verify = async () => {
    const apiKey = input.value.trim();
    if (!apiKey) return say("");
    button.disabled = true;
    say("", "", "spinner");
    const msg: WorkerMessage = { type: "test-key", provider, apiKey };
    const result: TestKeyResult = await browser.runtime.sendMessage(msg);
    button.disabled = false;
    if (!result.ok) return say(result.message, "bad", "alert");
    await updateSettings({ [FIELD[provider]]: apiKey });
    say("", "ok", "check");
  };
  input.value = saved;
  if (saved) say("", "ok", "check");
  button.addEventListener("click", verify);
  input.addEventListener("keydown", (e) => e.key === "Enter" && verify());
}

async function init() {
  for (const i of document.querySelectorAll<HTMLElement>("i[data-icon]")) i.innerHTML = icon(i.dataset.icon as IconName, 15);
  const s = await loadSettings();
  keyField("deepseek", keyOf(s, "deepseek"));
  keyField("claude", keyOf(s, "claude"));
  translator.value = s.translator;
  reviewer.value = s.reviewer;
  for (const l of LANGUAGES) lang.add(new Option(l.label, l.code));
  lang.value = s.target.code;

  lang.addEventListener("change", () => updateSettings({ target: LANGUAGES.find((l) => l.code === lang.value)! }));
  translator.addEventListener("change", () => updateSettings({ translator: translator.value.trim() || DEFAULT_TRANSLATOR }));
  reviewer.addEventListener("change", () => updateSettings({ reviewer: reviewer.value.trim() }));
}

void init();
