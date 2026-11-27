import type { Browser } from "wxt/browser";
import { isInLanguage } from "./lang";
import { TRANSLATE_PORT, type PageState, type PageStatus, type TranslateEvent, type TranslateRequest } from "./protocol";
import { applyTranslation, restoreOriginal, type Applied } from "./render";
import { collectSegments, type Segment } from "./segment";
import { loadSettings } from "./settings";

const FIRST_BATCH = 30;
const BATCH = 30;
const PARALLEL = 5;

export class PageTranslator {
  private state: PageState = "off";
  private error: string | undefined;
  private lang = "zh-CN";
  private segments: Segment[] = [];
  private translations = new Map<number, string>();
  private applied = new Map<number, Applied>();
  private pending = new Map<number, string>();
  private ports = new Map<Browser.runtime.Port, () => void>();
  private frame = 0;
  private run = 0;

  constructor(private onChange: (status: PageStatus) => void) {}

  status(): PageStatus {
    return { state: this.state, done: this.applied.size, total: this.segments.length, error: this.error };
  }

  async toggle(): Promise<PageStatus> {
    if (this.state === "off" || this.state === "error") await this.start();
    else this.stop();
    return this.status();
  }

  async start() {
    const settings = await loadSettings();
    this.lang = settings.target.code;
    this.error = undefined;
    if (!this.segments.length) this.segments = collectSegments(document.body, (t) => isInLanguage(t, this.lang));
    this.setState("translating");
    for (const seg of this.segments) {
      const known = this.translations.get(seg.id);
      if (known !== undefined) this.pending.set(seg.id, known);
    }
    this.flush();
    const missing = this.readingOrder().filter((id) => !this.translations.has(id));
    if (!missing.length) return this.finishIfComplete();
    const run = ++this.run;
    const [first, ...rest] = chunk(missing, FIRST_BATCH, BATCH);
    let firstArrived!: () => void;
    const arrived = new Promise<void>((r) => (firstArrived = r));
    const firstDone = this.request(first!, run, firstArrived).then(firstArrived);
    await arrived;
    await Promise.all([firstDone, runLimited(rest.map((ids) => () => this.request(ids, run)), PARALLEL)]);
    this.finishIfComplete();
  }

  stop() {
    this.run++;
    for (const [port, end] of this.ports) {
      port.disconnect();
      end();
    }
    this.pending.clear();
    clearTimeout(this.frame);
    this.frame = 0;
    for (const seg of this.segments) {
      const applied = this.applied.get(seg.id);
      if (applied) restoreOriginal(seg, applied);
    }
    this.applied.clear();
    this.setState("off");
  }

  private request(ids: number[], run: number, onFirst?: () => void): Promise<void> {
    if (this.state !== "translating" || run !== this.run) return Promise.resolve();
    const req: TranslateRequest = {
      page: {
        url: location.href,
        title: document.title,
        segments: this.segments.map((s) => ({ id: s.id, source: s.source })),
      },
      ids,
    };
    return new Promise((resolve) => {
      const port = browser.runtime.connect({ name: TRANSLATE_PORT });
      const end = () => {
        this.ports.delete(port);
        resolve();
      };
      this.ports.set(port, end);
      port.onMessage.addListener((e: TranslateEvent) => {
        onFirst?.();
        if (e.type === "segment") {
          this.translations.set(e.id, e.text);
          if (this.state === "translating") {
            this.pending.set(e.id, e.text);
            this.schedule();
          }
        } else if (e.type === "error") {
          this.error = e.message;
          this.setState("error");
          port.disconnect();
          end();
        } else {
          port.disconnect();
          end();
        }
      });
      port.onDisconnect.addListener(end);
      port.postMessage(req);
    });
  }

  private schedule() {
    if (this.frame) return;
    const run = () => this.flush();
    this.frame = window.setTimeout(run, 60);
    requestAnimationFrame(run);
  }

  private flush() {
    clearTimeout(this.frame);
    this.frame = 0;
    if (!this.pending.size) return;
    const batch = [...this.pending];
    this.pending.clear();
    const byId = new Map(this.segments.map((s) => [s.id, s]));
    keepReadingPosition(this.segments, () => {
      for (const [id, text] of batch) {
        const seg = byId.get(id);
        if (!seg || this.applied.has(id)) continue;
        this.applied.set(id, applyTranslation(seg, text, this.lang));
        seg.block.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
      }
    });
    this.onChange(this.status());
    this.finishIfComplete();
  }

  private finishIfComplete() {
    const complete = !this.pending.size && this.segments.every((s) => this.translations.has(s.id));
    if (this.state === "translating" && complete) this.setState("done");
  }

  private setState(state: PageState) {
    this.state = state;
    document.documentElement.dataset.mtState = state;
    this.onChange(this.status());
  }

  private readingOrder(): number[] {
    const h = innerHeight;
    const scored = this.segments.map((s) => {
      const top = s.block.getBoundingClientRect().top;
      const rank = top >= -h && top < h * 1.5 ? top : top >= h * 1.5 ? 1e6 + top : 2e6 - top;
      return { id: s.id, rank };
    });
    return scored.sort((a, b) => a.rank - b.rank).map((s) => s.id);
  }
}

function keepReadingPosition(segments: Segment[], write: () => void) {
  const anchor = readingAnchor(segments);
  const before = anchor?.getBoundingClientRect().top;
  write();
  if (!anchor || before === undefined) return;
  const delta = anchor.getBoundingClientRect().top - before;
  if (Math.abs(delta) >= 1) scrollerOf(anchor).scrollTop += delta;
}

// The paragraph the reader is on: in the main text column, nearest the upper-third reading line.
function readingAnchor(segments: Segment[]): HTMLElement | undefined {
  const visible = segments
    .map((s) => ({ s, r: s.block.getBoundingClientRect() }))
    .filter(({ r }) => r.height > 0 && r.bottom > 0 && r.top < innerHeight)
    .filter(({ s }) => scrollsWithPage(s.block));
  const main = visible.reduce<(typeof visible)[number] | undefined>((a, b) => (!a || b.s.source.length > a.s.source.length ? b : a), undefined);
  if (!main) return undefined;
  const line = innerHeight / 3;
  const column = visible.filter(({ r }) => Math.abs(r.left - main.r.left) < 48);
  return column.reduce((a, b) => (Math.abs(b.r.top - line) < Math.abs(a.r.top - line) ? b : a)).s.block;
}

function scrollsWithPage(el: Element): boolean {
  for (let p: Element | null = el; p; p = p.parentElement) {
    const { position } = getComputedStyle(p);
    if (position === "fixed" || position === "sticky") return false;
  }
  return true;
}

function scrollerOf(el: Element): Element {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if ((overflowY === "auto" || overflowY === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return document.scrollingElement ?? document.documentElement;
}

function chunk(ids: number[], first: number, size: number): number[][] {
  const out = [ids.slice(0, first)];
  for (let i = first; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

async function runLimited(tasks: (() => Promise<void>)[], limit: number) {
  const queue = [...tasks];
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (queue.length) await queue.shift()!();
    }),
  );
}
