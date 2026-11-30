import type { CaptureResult, Crop, ImageResult, ImageText, WorkerMessage } from "./protocol";
import { UI_ATTR } from "./segment";

// Images big enough to carry readable text; icons, avatars and thumbnails stay out.
const MIN_WIDTH = 240;
const MIN_HEIGHT = 120;
const MAX_IMAGES = 80;
// Capture once scrolling has paused, so the image is where it was measured.
const SETTLE_MS = 400;
const CARD_TAG = "mt-image-text";

type Phase = "watching" | "queued" | "reading" | "done";

/**
 * Reads the text inside images as they come fully into view and shows it, translated, in a card
 * under each image. The image is captured from the screen, so it works for any picture the
 * reader can see, without fetching it again.
 */
export class ImageTranslator {
  private phase = new Map<HTMLImageElement, Phase>();
  private cards = new Map<HTMLImageElement, HTMLElement>();
  private queue: HTMLImageElement[] = [];
  private visible = new Set<HTMLImageElement>();
  private observer: IntersectionObserver | null = null;
  private capturing = false;
  private waitingCards: (() => void)[] = [];
  private settleTimer = 0;
  private run = 0;

  constructor(
    private onChange: () => void,
    private write: (dom: () => void) => void,
  ) {}

  counts(): { done: number; total: number } {
    let done = 0;
    let total = 0;
    for (const p of this.phase.values()) {
      if (p === "watching") continue;
      total++;
      if (p === "done") done++;
    }
    return { done, total };
  }

  start() {
    this.stop();
    this.run++;
    this.observer = new IntersectionObserver((entries) => this.seen(entries), { threshold: [0, 0.25, 0.5, 0.75, 0.95, 1] });
    this.scan(document.body);
  }

  stop() {
    this.run++;
    this.observer?.disconnect();
    this.observer = null;
    clearTimeout(this.settleTimer);
    this.write(() => {
      for (const card of this.cards.values()) card.remove();
    });
    this.cards.clear();
    this.phase.clear();
    this.visible.clear();
    this.queue = [];
    this.waitingCards = [];
    this.capturing = false;
  }

  /** Starts watching the images under `root`. */
  scan(root: ParentNode) {
    if (!this.observer) return;
    for (const img of root.querySelectorAll("img")) {
      if (this.phase.size >= MAX_IMAGES) return;
      if (this.phase.has(img) || img.closest(`[${UI_ATTR}]`)) continue;
      this.phase.set(img, "watching");
      this.observer.observe(img);
    }
  }

  private seen(entries: IntersectionObserverEntry[]) {
    for (const e of entries) {
      const img = e.target as HTMLImageElement;
      if (e.isIntersecting) this.visible.add(img);
      else this.visible.delete(img);
    }
    clearTimeout(this.settleTimer);
    this.settleTimer = window.setTimeout(() => this.enqueueVisible(), SETTLE_MS);
  }

  private enqueueVisible() {
    for (const img of this.visible) {
      if (this.phase.get(img) !== "watching" || !readable(img) || !cropOf(img)) continue;
      this.phase.set(img, "queued");
      this.queue.push(img);
    }
    this.onChange();
    void this.pump();
  }

  private async pump() {
    if (this.capturing) return;
    const run = this.run;
    while (this.queue.length && run === this.run) {
      const img = this.queue.shift()!;
      const crop = cropOf(img);
      if (!crop) {
        this.phase.set(img, "watching");
        continue;
      }
      this.capturing = true;
      const shot = await send<CaptureResult>({ type: "capture", crop, ratio: devicePixelRatio });
      this.capturing = false;
      if (run !== this.run) return;
      this.flushCards();
      if (!shot?.ok) {
        console.warn("[borderless] image capture failed", shot?.message);
        this.phase.set(img, "done");
        this.onChange();
        continue;
      }
      this.phase.set(img, "reading");
      void this.read(img, shot.jpeg, run);
    }
  }

  private async read(img: HTMLImageElement, jpeg: string, run: number) {
    const result = await send<ImageResult>({ type: "image", src: img.currentSrc || img.src, jpeg });
    if (run !== this.run) return;
    this.phase.set(img, "done");
    if (result?.ok && result.blocks.length) {
      const show = () => this.showCard(img, result.blocks);
      if (this.capturing) this.waitingCards.push(show);
      else show();
    } else if (!result?.ok) console.warn("[borderless] image read failed", result?.message);
    this.onChange();
  }

  private flushCards() {
    for (const show of this.waitingCards.splice(0)) show();
  }

  private showCard(img: HTMLImageElement, blocks: ImageText[]) {
    if (!img.isConnected) return;
    const card = renderCard(blocks, img.getBoundingClientRect().width);
    this.write(() => anchorOf(img).after(card));
    this.cards.set(img, card);
  }
}

function readable(img: HTMLImageElement): boolean {
  const r = img.getBoundingClientRect();
  return r.width >= MIN_WIDTH && r.height >= MIN_HEIGHT && img.naturalWidth >= MIN_WIDTH && img.complete && getComputedStyle(img).visibility !== "hidden";
}

/** The part of the image on screen, when that is all of it or most of the screen. */
function cropOf(img: HTMLImageElement): Crop | null {
  const r = img.getBoundingClientRect();
  const top = Math.max(0, r.top);
  const bottom = Math.min(innerHeight, r.bottom);
  const left = Math.max(0, r.left);
  const right = Math.min(innerWidth, r.right);
  if (right - left < r.width - 2) return null;
  const whole = top - r.top < 2 && r.bottom - bottom < 2;
  const fillsScreen = bottom - top >= innerHeight * 0.8;
  if (!whole && !fillsScreen) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The outermost element that holds only this image, so the card sits below it in the flow. */
function anchorOf(img: HTMLImageElement): Element {
  let el: Element = img;
  for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    if (parent.children.length !== 1 || parent.textContent?.trim()) break;
    el = parent;
  }
  return el;
}

function renderCard(blocks: ImageText[], width: number): HTMLElement {
  const card = document.createElement(CARD_TAG);
  card.setAttribute(UI_ATTR, "");
  card.style.cssText = [
    "display:block",
    "box-sizing:border-box",
    `width:${Math.round(width)}px`,
    "max-width:100%",
    "margin:6px auto 16px",
    "padding:10px 14px",
    "border-left:3px solid #2e2e38",
    "background:#f4f4f7",
    "color:#2e2e38",
    "font:14px/1.55 system-ui,-apple-system,sans-serif",
    "text-align:left",
    "white-space:normal",
    "letter-spacing:normal",
  ].join(";");
  for (const block of blocks) {
    const line = document.createElement("span");
    line.style.cssText = "display:block;margin:2px 0";
    line.textContent = block.text;
    card.append(line);
  }
  return card;
}

async function send<T>(msg: WorkerMessage): Promise<T | undefined> {
  try {
    return (await browser.runtime.sendMessage(msg)) as T;
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) } as T;
  }
}
