import monoFont from "@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2?inline";
import { icon } from "@/lib/icons";
import { PageTranslator } from "@/lib/page";
import type { PageStatus, TabMessage, WorkerMessage } from "@/lib/protocol";
import { UI_ATTR } from "@/lib/segment";
import { loadSettings } from "@/lib/settings";

declare global {
  interface Window {
    __borderless?: boolean;
  }
}

// Injected on demand (toolbar, shortcut) or registered for always-translate sites, so it can
// arrive twice in one page; the second copy does nothing.
export default defineContentScript({
  matches: [],
  registration: "runtime",
  runAt: "document_idle",
  async main() {
    if (window.__borderless) return;
    window.__borderless = true;
    const pill = new StatusPill(() => void translator.toggle());
    const translator = new PageTranslator((s) => pill.show(s));

    browser.runtime.onMessage.addListener((msg: TabMessage, _sender, respond) => {
      respond(msg.type === "toggle" ? translator.toggle() : translator.status());
    });

    const { autoSites } = await loadSettings();
    if (!autoSites.includes(location.hostname)) {
      pill.offer = () => void browser.runtime.sendMessage({ type: "offer-auto", host: location.hostname } satisfies WorkerMessage);
      return;
    }
    await parsed();
    void translator.start();
  },
});

/** Always-translate sites load the script at document start; translation starts once the HTML is parsed. */
function parsed(): Promise<void> {
  if (document.readyState !== "loading") return Promise.resolve();
  return new Promise((resolve) => document.addEventListener("DOMContentLoaded", () => resolve(), { once: true }));
}

class StatusPill {
  /** On a site that is not always translated, a finished page offers to always translate it. */
  offer: (() => void) | null = null;
  private host: HTMLElement | null = null;
  private offerChip!: HTMLElement;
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
    this.offerChip.hidden = !(s.state === "done" && this.offer);
    if (s.state === "done") this.hideTimer = window.setTimeout(() => host.classList.add("rest"), this.offerChip.hidden ? 1600 : 8000);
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
          color: #f9f9fb; background: #2e2e38;
          transition: all 0.35s cubic-bezier(.3,.7,.4,1);
        }
        .face { display: flex; align-items: center; justify-content: center; gap: 7px; }
        .glyph { display: flex; color: #b8b8c8; }
        .label[hidden] { display: none; }
        .icon-spinner { animation: spin 0.9s linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }
        :host(.pulse) .glyph { animation: pulse 1.4s ease-in-out infinite; }
        .track { height: 2px; border-radius: 2px; background: rgba(255, 255, 255, 0.12); }
        .bar { height: 100%; width: 0; border-radius: 2px; background: #f9f9fb; transition: width 0.3s ease; }
        :host([data-state="error"]) button { background: #9a3a2a; }
        :host([data-state="error"]) .glyph { color: #ffd2c4; }
        :host([data-state="done"]) .track, :host([data-state="error"]) .track { display: none; }
        :host([data-state="done"]) .glyph { color: #9fd3b0; }
        :host(.pulse) .bar { animation: pulse 1.4s ease-in-out infinite; }
        @keyframes pulse { 50% { opacity: 0.35; } }
        :host(.rest) button { width: 12px; max-width: 12px; min-width: 0; height: 12px; padding: 0; opacity: 0.6; background: #2e2e38; border-color: rgba(255,255,255,.5); }
        :host(.rest) .face { display: none; }
        :host(.rest) button:hover { width: auto; max-width: 360px; min-width: 34px; height: auto; padding: 9px 14px 8px; opacity: 1; background: #2e2e38; border-color: rgba(255,255,255,.09); }
        :host(.rest) button:hover .face { display: flex; }
        :host(.rest) .label { white-space: nowrap; }
        .row { display: flex; align-items: center; gap: 8px; }
        .offer {
          padding: 8px 13px; border: 1px solid #d9d9e3; border-radius: 999px; cursor: pointer;
          font: 500 12px/1.2 -apple-system, "PingFang SC", system-ui, sans-serif; color: #2e2e38; background: #f9f9fb;
        }
        .offer:hover { border-color: #9494a8; }
        .offer[hidden], :host(.rest) .offer { display: none; }
      </style>
      <div class="row"><span class="offer" role="button" hidden>总是翻译此站</span><button><span class="face"><span class="glyph"></span><span class="label"></span></span><span class="track"><span class="bar"></span></span></button></div>`;
    this.label = root.querySelector(".label")!;
    this.bar = root.querySelector(".bar")!;
    this.glyph = root.querySelector(".glyph")!;
    this.button = root.querySelector("button")!;
    this.button.addEventListener("click", this.onClick);
    this.offerChip = root.querySelector(".offer")!;
    this.offerChip.addEventListener("click", () => {
      this.offerChip.hidden = true;
      this.offer?.();
    });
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
