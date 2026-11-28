import { PageTranslator } from "@/lib/page";
import type { PageStatus, TabMessage } from "@/lib/protocol";
import { UI_ATTR } from "@/lib/segment";
import { loadSettings } from "@/lib/settings";

export default defineContentScript({
  matches: ["<all_urls>"],
  runAt: "document_idle",
  async main() {
    const pill = new StatusPill(() => void translator.toggle());
    const translator = new PageTranslator((s) => pill.show(s));

    browser.runtime.onMessage.addListener((msg: TabMessage, _sender, respond) => {
      respond(msg.type === "toggle" ? translator.toggle() : translator.status());
    });

    const { autoSites } = await loadSettings();
    if (autoSites.includes(location.hostname)) void translator.start();
  },
});

class StatusPill {
  private host: HTMLElement | null = null;
  private label!: HTMLElement;
  private bar!: HTMLElement;
  private hideTimer = 0;

  constructor(private onClick: () => void) {}

  show(s: PageStatus) {
    clearTimeout(this.hideTimer);
    if (s.state === "off") return this.host?.remove();
    this.mount();
    const host = this.host!;
    host.dataset.state = s.state;
    host.classList.remove("rest");
    const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
    this.bar.style.width = `${s.state === "translating" ? pct : 100}%`;
    host.classList.toggle("pulse", s.state === "reviewing");
    if (s.state === "translating") this.label.textContent = `翻译中 ${s.done}/${s.total}`;
    else if (s.state === "reviewing") this.label.textContent = "校对中…";
    else if (s.state === "error") this.label.textContent = `翻译失败：${s.error ?? "未知错误"} · ${s.done ? "点此看原文" : "点此重试"}`;
    else {
      this.label.textContent = "已翻译 · 点此看原文 ⌥A";
      this.hideTimer = window.setTimeout(() => host.classList.add("rest"), 2200);
    }
  }

  private mount() {
    if (this.host?.isConnected) return;
    const host = document.createElement("mt-status");
    host.setAttribute(UI_ATTR, "");
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>
        :host { all: initial; position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; }
        button {
          display: flex; flex-direction: column; gap: 6px; overflow: hidden;
          max-width: 360px; padding: 9px 14px 8px; border: 0; border-radius: 999px; cursor: pointer;
          font: 500 12.5px/1.2 -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
          color: #f5f5f4; background: rgba(28, 25, 23, 0.82); backdrop-filter: blur(12px);
          box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18); transition: all 0.35s ease;
        }
        .track { height: 2px; border-radius: 2px; background: rgba(255, 255, 255, 0.15); }
        .bar { height: 100%; width: 0; border-radius: 2px; background: #f5f5f4; transition: width 0.3s ease; }
        :host([data-state="error"]) button { background: rgba(153, 27, 27, 0.9); }
        :host([data-state="done"]) .track { display: none; }
        :host(.pulse) .bar { animation: pulse 1.4s ease-in-out infinite; }
        @keyframes pulse { 50% { opacity: 0.35; } }
        :host(.rest) button { max-width: 12px; height: 12px; padding: 0; opacity: 0.45; }
        :host(.rest) button:hover { max-width: 360px; height: auto; padding: 9px 14px 8px; opacity: 1; }
        :host(.rest) .label { white-space: nowrap; }
      </style>
      <button><span class="label"></span><span class="track"><span class="bar"></span></span></button>`;
    this.label = root.querySelector(".label")!;
    this.bar = root.querySelector(".bar")!;
    root.querySelector("button")!.addEventListener("click", this.onClick);
    document.documentElement.append(host);
    this.host = host;
  }
}
