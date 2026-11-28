import type { PageStatus, TabMessage } from "@/lib/protocol";
import { PROVIDER_NAMES, loadSettings, missingKey, updateSettings } from "@/lib/settings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const toggle = $<HTMLButtonElement>("toggle");
const hint = $("hint");
const auto = $<HTMLInputElement>("auto");

const LABELS: Record<PageStatus["state"], string> = {
  off: "翻译此页",
  translating: "翻译中… 点击显示原文",
  reviewing: "校对中… 点击显示原文",
  done: "显示原文",
  error: "重试",
};

async function send(tabId: number, msg: TabMessage): Promise<PageStatus | undefined> {
  return browser.tabs.sendMessage(tabId, msg).catch(() => undefined);
}

function render(status: PageStatus | undefined) {
  if (!status) {
    toggle.disabled = true;
    toggle.textContent = "这个页面不能翻译";
    hint.textContent = "浏览器内置页面和扩展商店不支持";
    return;
  }
  toggle.disabled = false;
  toggle.textContent = status.state === "error" && status.done ? "显示原文" : LABELS[status.state];
  hint.textContent = status.state === "error" ? status.error ?? "" : status.state === "translating" ? `${status.done}/${status.total} 段` : "快捷键 ⌥A";
}

async function init() {
  const settings = await loadSettings();
  $("settings").addEventListener("click", (e) => {
    e.preventDefault();
    void browser.runtime.openOptionsPage();
  });
  const lacking = missingKey(settings);
  if (lacking) {
    toggle.textContent = `先设置 ${PROVIDER_NAMES[lacking]} API key`;
    toggle.addEventListener("click", () => void browser.runtime.openOptionsPage());
    return;
  }
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const host = tab?.url ? new URL(tab.url).hostname : "";
  $("site").textContent = host || "当前页面";
  auto.checked = settings.autoSites.includes(host);
  auto.disabled = !host;
  auto.addEventListener("change", async () => {
    const { autoSites } = await loadSettings();
    const next = autoSites.filter((h) => h !== host);
    await updateSettings({ autoSites: auto.checked ? [...next, host] : next });
  });
  if (tab?.id === undefined) return render(undefined);
  const tabId = tab.id;
  render(await send(tabId, { type: "status" }));
  toggle.addEventListener("click", async () => {
    render(await send(tabId, { type: "toggle" }));
    window.close();
  });
}

void init();
