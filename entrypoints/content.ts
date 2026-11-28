import monoFont from "@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2?inline";
import { icon } from "@/lib/icons";
import { PageTranslator } from "@/lib/page";
import type { PageStatus, TabMessage } from "@/lib/protocol";
import { UI_ATTR } from "@/lib/segment";
import { loadSettings } from "@/lib/settings";

declare global {
  interface Window {
    __mytranslator?: boolean;
  }
}

// Injected on demand (toolbar, shortcut) or registered for always-translate sites, so it can
// arrive twice in one page; the second copy does nothing.
export default defineContentScript({
  matches: [],
  registration: "runtime",
  runAt: "document_idle",
  async main() {
    if (window.__mytranslator) return;
    window.__mytranslator = true;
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
  private glyph!: HTMLElement;
  private button!: HTMLButtonElement;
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
    const [glyph, text, title] =
      s.state === "translating"
        ? (["spinner", `${s.done}/${s.total}`, "原文 ⌥A"] as const)
        : s.state === "reviewing"
          ? (["review", "", "原文 ⌥A"] as const)
          : s.state === "error"
            ? (["alert", s.error ?? "", s.done ? "原文 ⌥A" : "重试"] as const)
            : (["check", "", "原文 ⌥A"] as const);
    this.glyph.innerHTML = icon(glyph, 14);
    this.label.textContent = text;
    this.label.hidden = !text;
    this.button.title = title;
    if (s.state === "done") this.hideTimer = window.setTimeout(() => host.classList.add("rest"), 1600);
  }

  private mount() {
    if (this.host?.isConnected) return;
    loadPillFont();
    const host = document.createElement("mt-status");
    host.setAttribute(UI_ATTR, "");
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>
        :host { all: initial; position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; }
        button {
          display: flex; flex-direction: column; gap: 7px; overflow: hidden; min-width: 34px;
          max-width: 360px; padding: 9px 14px 8px; border: 1px solid rgba(255, 255, 255, 0.09); border-radius: 999px; cursor: pointer;
          font: 500 12px/1.2 "MT Geist Mono", ui-monospace, "SF Mono", Menlo, "PingFang SC", monospace;
          font-variant-numeric: tabular-nums; letter-spacing: 0.02em;
          color: #f3ece1; background: linear-gradient(180deg, rgba(42, 37, 30, 0.86), rgba(20, 17, 13, 0.9));
          backdrop-filter: blur(14px) saturate(1.4); -webkit-backdrop-filter: blur(14px) saturate(1.4);
          box-shadow: 0 1px 0 rgba(255, 255, 255, 0.08) inset, 0 2px 6px rgba(0, 0, 0, 0.12), 0 12px 32px -10px rgba(0, 0, 0, 0.35);
          transition: all 0.35s cubic-bezier(.3,.7,.4,1);
        }
        button:hover { box-shadow: 0 1px 0 rgba(255, 255, 255, 0.1) inset, 0 2px 6px rgba(0, 0, 0, 0.14), 0 16px 36px -10px rgba(0, 0, 0, 0.45); }
        .face { display: flex; align-items: center; justify-content: center; gap: 7px; }
        .glyph { display: flex; color: #e9a073; }
        .label[hidden] { display: none; }
        .icon-spinner { animation: spin 0.9s linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }
        :host(.pulse) .glyph { animation: pulse 1.4s ease-in-out infinite; }
        .track { height: 2px; border-radius: 2px; background: rgba(255, 255, 255, 0.12); }
        .bar { height: 100%; width: 0; border-radius: 2px; background: linear-gradient(90deg, #c4622d, #f0b088); transition: width 0.3s ease; }
        :host([data-state="error"]) button { background: linear-gradient(180deg, rgba(150, 45, 28, 0.92), rgba(110, 30, 18, 0.94)); }
        :host([data-state="error"]) .glyph { color: #ffd2c4; }
        :host([data-state="done"]) .track, :host([data-state="error"]) .track { display: none; }
        :host([data-state="done"]) .glyph { color: #9fd3b0; }
        :host(.pulse) .bar { animation: pulse 1.4s ease-in-out infinite; }
        @keyframes pulse { 50% { opacity: 0.35; } }
        :host(.rest) button { width: 12px; max-width: 12px; min-width: 0; height: 12px; padding: 0; opacity: 0.5; background: #c4622d; border-color: rgba(255,255,255,.3); }
        :host(.rest) .face { display: none; }
        :host(.rest) button:hover { width: auto; max-width: 360px; min-width: 34px; height: auto; padding: 9px 14px 8px; opacity: 1; background: linear-gradient(180deg, rgba(42, 37, 30, 0.86), rgba(20, 17, 13, 0.9)); border-color: rgba(255,255,255,.09); }
        :host(.rest) button:hover .face { display: flex; }
        :host(.rest) .label { white-space: nowrap; }
      </style>
      <button><span class="face"><span class="glyph"></span><span class="label"></span></span><span class="track"><span class="bar"></span></span></button>`;
    this.label = root.querySelector(".label")!;
    this.bar = root.querySelector(".bar")!;
    this.glyph = root.querySelector(".glyph")!;
    this.button = root.querySelector("button")!;
    this.button.addEventListener("click", this.onClick);
    document.documentElement.append(host);
    this.host = host;
  }
}

let fontLoaded = false;

/** Registers the pill's numeral font from bundled bytes, so no page CSP or web-accessible resource is involved. */
function loadPillFont() {
  if (fontLoaded) return;
  fontLoaded = true;
  const bytes = Uint8Array.from(atob(monoFont.slice(monoFont.indexOf(",") + 1)), (c) => c.charCodeAt(0));
  const face = new FontFace("MT Geist Mono", bytes.buffer, { weight: "100 900" });
  document.fonts.add(face);
  void face.load().catch(() => {});
}
