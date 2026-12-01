import type { PageStatus, TabMessage, WorkerMessage } from "@/lib/protocol";
import { icon, type IconName } from "@/lib/icons";
import { PROVIDER_NAMES, loadSettings, missingKey, updateSettings } from "@/lib/settings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const toggle = $<HTMLButtonElement>("toggle");
const hint = $("hint");
const auto = $<HTMLInputElement>("auto");

function face(status: PageStatus): [IconName, string] {
  switch (status.state) {
    case "off":
      return ["translate", "翻译"];
    case "translating":
      return ["spinner", `${status.done}/${status.total}`];
    case "reviewing":
      return ["review", "校对中"];
    case "done":
      return ["original", "原文"];
    case "error":
      return status.done ? ["original", "原文"] : ["retry", "重试"];
  }
}

function label(name: IconName, text: string) {
  toggle.innerHTML = `${icon(name)}<span></span>`;
  toggle.querySelector("span")!.textContent = text;
}

// The background injects the translator on demand; opening this popup grants it this tab.
async function send(tabId: number, msg: TabMessage): Promise<PageStatus | undefined> {
  const req: WorkerMessage = { type: "tab", tabId, msg };
  return browser.runtime.sendMessage(req).catch(() => undefined);
}

function render(status: PageStatus | undefined) {
  if (!status) {
    toggle.disabled = true;
    label("ban", "不可翻译");
    hint.hidden = true;
    return;
  }
  toggle.disabled = false;
  label(...face(status));
  if (status.state === "error") hint.textContent = status.error ?? "";
}

async function init() {
  const settings = await loadSettings();
  $("settings").innerHTML = icon("settings");
  $("auto-icon").innerHTML = icon("auto", 14);
  $("settings").addEventListener("click", (e) => {
    e.preventDefault();
    void browser.runtime.openOptionsPage();
  });
  const lacking = missingKey(settings);
  if (lacking) {
    label("key", `${PROVIDER_NAMES[lacking]} API key`);
    hint.hidden = true;
    auto.closest("label")!.hidden = true;
    toggle.addEventListener("click", () => void browser.runtime.openOptionsPage());
    return;
  }
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const host = tab?.url ? new URL(tab.url).hostname : "";
  $("site").textContent = host || "当前页面";
  auto.checked = settings.autoSites.includes(host);
  auto.disabled = !host;
  const { offer } = await browser.storage.session.get("offer");
  if (offer) void browser.storage.session.remove("offer");
  if (offer === host && !auto.checked) auto.closest("label")!.classList.add("offered");
  auto.addEventListener("change", async () => {
    const origins = [`*://${host}/*`];
    // The permission prompt needs this click, so it comes before anything else is awaited.
    if (auto.checked && !(await browser.permissions.request({ origins }))) {
      auto.checked = false;
      return;
    }
    const { autoSites } = await loadSettings();
    const next = autoSites.filter((h) => h !== host);
    await updateSettings({ autoSites: auto.checked ? [...next, host] : next });
    if (!auto.checked) await browser.permissions.remove({ origins }).catch(() => false);
    await browser.runtime.sendMessage({ type: "auto-sites" } satisfies WorkerMessage);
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
