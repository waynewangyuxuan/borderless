import type { Browser } from "wxt/browser";
import { ImageTranslator } from "./images";
import { isInLanguage } from "./lang";
import { TRANSLATE_PORT, type PageDoc, type PageState, type PageStatus, type TranslateEvent, type WorkRequest } from "./protocol";
import { adaptStyle, applyTranslation, restoreOriginal, restoreStyle, type Applied, type SavedStyle } from "./render";
import { blockOf, collectSegments, roleOf, type Run, type Segment } from "./segment";
import { loadSettings, reviews } from "./settings";

// The screen being read goes first in a small batch. The rest goes in large chunks so each
// request sees more of the page at once and fewer requests reread it.
const FIRST_BATCH = 20;
const SCREEN_CHARS = 1_200;
const SCREEN_MAX = 12;
const SCREEN_PARALLEL = 6;
const CHUNK_CHARS = 12_000;
const CHUNK_MAX = 200;
const PARALLEL = 4;
const CONTEXT_CHARS = 200_000;

// Pages keep changing after the first pass: content loads in, sections open, scripts rewrite
// text. Changes are gathered until the page is quiet, then what changed is translated again.
const SETTLE_MS = 80;
const SETTLE_MAX_MS = 400;
// A block the page rewrites more often than this (a clock, a live counter) stays as the page has it.
const CHURN_LIMIT = 5;
const WATCH: MutationObserverInit = {
  childList: true,
  subtree: true,
  characterData: true,
  attributes: true,
  attributeFilter: ["hidden", "open", "class", "style"],
};

interface Translation {
  text: string;
  reviewed: boolean;
}

export class PageTranslator {
  private state: PageState = "off";
  private error: string | undefined;
  private lang = "zh-CN";
  private reviewing = false;
  private settled = false;
  private run = 0;
  private nextId = 1;
  /** Segments on the page now, in the order they were found. */
  private segments = new Map<number, Segment>();
  /** The first pass; the page is done when these are. */
  private firstPass = new Set<number>();
  /** By source text, so text the page renders again is not translated again. */
  private known = new Map<string, Translation>();
  private applied = new Map<number, Applied>();
  private kept = new Set<number>();
  private styled = new Map<HTMLElement, SavedStyle>();
  private pending = new Map<number, string>();
  private ports = new Map<Browser.runtime.Port, () => void>();
  private frame = 0;
  /** Each segment's original nodes and the nodes showing its translation. */
  private owner = new WeakMap<Node, Segment>();
  private churn = new WeakMap<HTMLElement, number>();
  private frozen = new WeakSet<HTMLElement>();
  private observer: MutationObserver | null = null;
  private changes: MutationRecord[] = [];
  private settleTimer = 0;
  private settleSince = 0;
  private images = new ImageTranslator(
    () => this.onChange(this.status()),
    (dom) => this.quiet(() => keepReadingPosition([...this.segments.values()], (s) => rectOf(s, this.applied.get(s.id)), dom)),
  );

  constructor(private onChange: (status: PageStatus) => void) {}

  status(): PageStatus {
    return { state: this.state, done: this.applied.size + this.kept.size, total: this.segments.size, images: this.images.counts(), error: this.error };
  }

  toggle(): PageStatus {
    const retry = this.state === "error" && !this.applied.size;
    if (this.state === "off" || retry) void this.start();
    else this.stop();
    return this.status();
  }

  async start() {
    this.error = undefined;
    this.settled = false;
    this.setState("translating");
    const run = ++this.run;
    const settings = await loadSettings();
    if (run !== this.run) return;
    this.lang = settings.target.code;
    this.reviewing = reviews(settings);
    this.segments.clear();
    this.watch();
    this.images.start();
    const found = this.collect(document.body, false);
    this.firstPass = new Set(found.map((s) => s.id));
    const missing = this.readingOrder(this.queueKnown(found));
    this.flush();
    // The screen being read goes out at once in small parallel batches that carry only the screen's
    // own text, so they wait neither for the page brief nor for a long context. The rest follows in
    // large chunks that read the whole page.
    const visible = new Set(missing.filter((id) => onScreen(this.segments.get(id))));
    const screen = missing.filter((id) => visible.has(id));
    const rest = missing.filter((id) => !visible.has(id));
    const screenPage = this.page(screen, true);
    let firstReview = Promise.resolve();
    const screenDone = runLimited(
      chunk(screen, 0, (id) => this.segments.get(id)?.source.length ?? 0, SCREEN_CHARS, SCREEN_MAX).map((ids, i) =>
        // With nothing past the screen, the first screen batch reads the whole page and starts the brief.
        rest.length || i ? () => this.request({ kind: "translate", page: screenPage, ids, screen: true }, run) : () => this.request({ kind: "translate", page: this.page(ids), ids }, run),
      ),
      SCREEN_PARALLEL,
    ).then(() => {
      firstReview = this.reviewUnreviewed(run, screen);
    });
    const restDone = runLimited(this.chunks(rest, 0).map((ids) => () => this.request({ kind: "translate", page: this.page(ids), ids }, run)), PARALLEL);
    await Promise.all([screenDone, restDone]);
    if (run !== this.run || this.state === "error") return;
    this.setState(this.reviewing ? "reviewing" : "translating");
    await Promise.all([firstReview, this.reviewUnreviewed(run)]);
    if (run !== this.run) return;
    this.settled = true;
    this.finishIfComplete();
  }

  stop() {
    this.run++;
    this.images.stop();
    this.unwatch();
    for (const [port, end] of this.ports) {
      port.disconnect();
      end();
    }
    this.pending.clear();
    clearTimeout(this.frame);
    this.frame = 0;
    for (const seg of this.segments.values()) this.unapply(seg);
    for (const [el, saved] of this.styled) restoreStyle(el, saved);
    this.styled.clear();
    this.setState("off");
  }

  private collect(root: ParentNode, includeRoot: boolean): Segment[] {
    const accept = (run: Run) => !this.frozen.has(run.parent) && !run.nodes.some((n) => this.ownerOf(n));
    const found = collectSegments(root, { isTargetText: (t) => isInLanguage(t, this.lang), firstId: this.nextId, includeRoot, accept });
    for (const seg of found) {
      this.segments.set(seg.id, seg);
      for (const n of seg.nodes) this.owner.set(n, seg);
    }
    this.nextId += found.length;
    return found;
  }

  /** Shows what is already known; returns the ids still to translate. */
  private queueKnown(segs: Segment[]): number[] {
    const missing: number[] = [];
    for (const seg of segs) {
      const known = this.known.get(seg.source);
      if (known) this.pending.set(seg.id, known.text);
      else missing.push(seg.id);
    }
    return missing;
  }

  private chunks(ids: number[], first = FIRST_BATCH): number[][] {
    return chunk(ids, first, (id) => this.segments.get(id)?.source.length ?? 0, CHUNK_CHARS, CHUNK_MAX);
  }

  private untrack(seg: Segment) {
    this.segments.delete(seg.id);
    this.applied.delete(seg.id);
    this.kept.delete(seg.id);
    this.pending.delete(seg.id);
  }

  /** Puts the original back, unless the page has since replaced what the translation showed. */
  private unapply(seg: Segment) {
    const applied = this.applied.get(seg.id);
    if (applied && applied.current.every((n) => n.parentNode === seg.parent)) restoreOriginal(seg, applied);
    this.applied.delete(seg.id);
    this.kept.delete(seg.id);
  }

  private ownerOf(node: Node): Segment | undefined {
    for (let n: Node | null = node; n; n = n.parentNode) {
      const seg = this.owner.get(n);
      if (seg) return this.segments.get(seg.id) === seg ? seg : undefined;
    }
    return undefined;
  }

  private watch() {
    this.unwatch();
    this.observer = new MutationObserver((records) => this.noteChanges(records));
    this.observer.observe(document.body, WATCH);
  }

  private unwatch() {
    this.observer?.disconnect();
    this.observer = null;
    this.changes = [];
    clearTimeout(this.settleTimer);
    this.settleTimer = 0;
  }

  private noteChanges(records: MutationRecord[]) {
    if (!records.length) return;
    this.changes.push(...records);
    const now = performance.now();
    if (!this.settleTimer) this.settleSince = now;
    clearTimeout(this.settleTimer);
    const wait = Math.max(0, Math.min(SETTLE_MS, this.settleSince + SETTLE_MAX_MS - now));
    this.settleTimer = window.setTimeout(() => this.absorbChanges(), wait);
  }

  /** Runs our own DOM writes so the observer does not take them for the page's. */
  private quiet(write: () => void) {
    if (this.observer) this.noteChanges(this.observer.takeRecords());
    try {
      write();
    } finally {
      this.observer?.takeRecords();
    }
  }

  private absorbChanges() {
    this.settleTimer = 0;
    const records = this.changes.splice(0);
    if (!this.observer || this.state === "off") return;
    const byParent = new Map<Node, Segment[]>();
    for (const seg of this.segments.values()) {
      if (!seg.parent.isConnected) this.untrack(seg);
      else byParent.set(seg.parent, [...(byParent.get(seg.parent) ?? []), seg]);
    }
    // A page change lands in one of two places. In the originals, which stay out of the document
    // while translated: putting them back shows the change. Or over the translation itself, as when a
    // framework writes into the text node an element holds now: what is on screen is the page's.
    // Changes inside our wrapper clones and lent atoms are those elements rendering themselves.
    type Where = "originals" | "over translation";
    const changed = new Map<Segment, Where>();
    const touch = (seg: Segment, where: Where | null) => {
      if (where === "over translation" || (where && !changed.has(seg))) changed.set(seg, where);
    };
    const whereChanged = (seg: Segment, node: Node): Where | null => {
      const applied = this.applied.get(seg.id);
      if (!applied || !node.isConnected) return "originals";
      return node.nodeType === Node.TEXT_NODE && applied.current.includes(node) ? "over translation" : null;
    };
    const whereRemoved = (seg: Segment, node: Node): Where | null => {
      const applied = this.applied.get(seg.id);
      if (!applied) return "originals";
      return applied.current.includes(node) ? "over translation" : null;
    };
    const fresh = new Set<Element>();
    const paragraphChanged = (node: Node) => {
      const block = blockOf(node);
      const segs = block && byParent.get(block);
      if (segs) for (const s of segs) touch(s, "originals");
      else if (block) fresh.add(block);
    };
    for (const r of records) {
      // An attribute change never rewrites text, but it can reveal content that was hidden.
      if (r.type === "attributes") {
        if (r.target instanceof Element && r.target !== document.body && !this.ownerOf(r.target)) fresh.add(r.target);
        continue;
      }
      const own = this.ownerOf(r.target);
      if (own) touch(own, whereChanged(own, r.target));
      else if (r.type === "characterData") paragraphChanged(r.target);
      else {
        for (const n of r.removedNodes) {
          const gone = this.ownerOf(n);
          if (gone) touch(gone, whereRemoved(gone, n));
        }
        for (const n of r.addedNodes) {
          if (this.ownerOf(n)) continue;
          if (n instanceof Element) fresh.add(n);
          const inline = n instanceof Element ? roleOf(n) !== "block" : n.nodeType === Node.TEXT_NODE && /\p{L}/u.test(n.nodeValue ?? "");
          if (inline) paragraphChanged(r.target);
        }
      }
    }
    if (!changed.size && !fresh.size) return;

    this.quiet(() => {
      for (const [seg, where] of changed) {
        const count = (this.churn.get(seg.parent) ?? 0) + 1;
        this.churn.set(seg.parent, count);
        if (where === "originals") this.unapply(seg);
        this.untrack(seg);
        if (count > CHURN_LIMIT) this.frozen.add(seg.parent);
        else fresh.add(seg.parent);
      }
    });
    const found: Segment[] = [];
    for (const root of fresh) if (root.isConnected) this.images.scan(root);
    for (const root of fresh) {
      if (!root.isConnected || hasAncestorIn(root, fresh)) continue;
      if (root !== document.body && !(root.parentElement && blockOf(root.parentElement))) continue;
      found.push(...this.collect(root, root !== document.body));
    }
    const missing = this.queueKnown(found);
    this.schedule();
    this.onChange(this.status());
    if (missing.length) void this.translateLater(missing);
  }

  private async translateLater(ids: number[]) {
    const run = this.run;
    const ordered = this.readingOrder(ids);
    await runLimited(this.chunks(ordered).map((batch) => () => this.request({ kind: "translate", page: this.page(batch), ids: batch }, run, true)), PARALLEL);
    await this.reviewUnreviewed(run, ordered);
  }

  private inFlightReview = new Set<number>();

  private reviewUnreviewed(run: number, only?: number[]): Promise<void> {
    if (!this.reviewing) return Promise.resolve();
    const scope = only ?? [...this.segments.keys()];
    const ids = scope.filter((id) => {
      const seg = this.segments.get(id);
      const t = seg && this.known.get(seg.source);
      return t && !t.reviewed && !this.inFlightReview.has(id);
    });
    if (!ids.length) return Promise.resolve();
    for (const id of ids) this.inFlightReview.add(id);
    const translations: Record<number, string> = {};
    for (const seg of this.segments.values()) {
      const t = this.known.get(seg.source);
      if (t) translations[seg.id] = t.text;
    }
    return this.request({ kind: "review", page: this.page(ids), ids, translations }, run, true).finally(() => {
      for (const id of ids) this.inFlightReview.delete(id);
    });
  }

  /** The page as context for these ids: all of it unless it is too long to send, or only these. */
  private page(ids: number[], onlyThese = false): PageDoc {
    const wanted = new Set(ids);
    let room = onlyThese ? 0 : CONTEXT_CHARS;
    const segments = [];
    for (const s of this.segments.values()) {
      if (!wanted.has(s.id) && s.source.length > room) continue;
      room -= s.source.length;
      segments.push({ id: s.id, source: s.source });
    }
    return { url: location.href, title: document.title, segments };
  }

  /** Background work (review, text the page added later) never puts the page in an error state. */
  private request(req: WorkRequest, run: number, background = false): Promise<void> {
    if (this.state === "off" || this.state === "error" || run !== this.run) return Promise.resolve();
    return new Promise((resolve) => {
      const port = browser.runtime.connect({ name: TRANSLATE_PORT });
      const end = () => {
        this.ports.delete(port);
        resolve();
      };
      this.ports.set(port, end);
      port.onMessage.addListener((e: TranslateEvent) => {
        if (e.type === "segment") {
          const seg = this.segments.get(e.id);
          if (!seg) return;
          const before = this.known.get(seg.source);
          this.known.set(seg.source, { text: e.text, reviewed: e.reviewed });
          const shown = this.applied.has(e.id) || this.kept.has(e.id) || this.pending.has(e.id);
          if ((before?.text !== e.text || !shown) && this.state !== "off") {
            this.pending.set(e.id, e.text);
            this.schedule();
          }
        } else if (e.type === "error") {
          if (!background) {
            this.error = e.message;
            this.setState("error");
          } else console.info(`[borderless] ${req.kind} failed: ${e.message}`);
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
    const segments = [...this.segments.values()];
    const rect = (s: Segment) => rectOf(s, this.applied.get(s.id));
    this.quiet(() =>
      keepReadingPosition(segments, rect, () => {
        for (const [id, text] of batch) {
          const seg = this.segments.get(id);
          if (!seg) continue;
          const previous = this.applied.has(id);
          this.unapply(seg);
          const applied = applyTranslation(seg, text);
          if (!applied) {
            this.kept.add(id);
            continue;
          }
          if (!this.styled.has(seg.parent)) this.styled.set(seg.parent, adaptStyle(seg.parent, this.lang));
          this.applied.set(id, applied);
          for (const n of applied.current) this.owner.set(n, seg);
          // The page may keep updating the originals while they are out of the document.
          for (const n of seg.nodes) this.observer?.observe(n, WATCH);
          seg.parent.animate([{ opacity: previous ? 0.7 : 0.4 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
        }
      }),
    );
    this.onChange(this.status());
    this.finishIfComplete();
  }

  private finishIfComplete() {
    const translated = (id: number) => {
      const seg = this.segments.get(id);
      return !seg || this.known.has(seg.source);
    };
    const complete = this.settled && !this.pending.size && [...this.firstPass].every(translated);
    if ((this.state === "translating" || this.state === "reviewing") && complete) this.setState("done");
  }

  private setState(state: PageState) {
    this.state = state;
    document.documentElement.dataset.mtState = state;
    this.onChange(this.status());
  }

  private readingOrder(ids: number[]): number[] {
    const h = innerHeight;
    const scored = ids.flatMap((id) => {
      const seg = this.segments.get(id);
      if (!seg) return [];
      const top = rectOf(seg).top;
      const rank = top >= -h && top < h * 1.5 ? top : top >= h * 1.5 ? 1e6 + top : 2e6 - top;
      return [{ id, rank }];
    });
    return scored.sort((a, b) => a.rank - b.rank).map((s) => s.id);
  }
}

function onScreen(seg: Segment | undefined): boolean {
  if (!seg) return false;
  const r = rectOf(seg);
  return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
}

function hasAncestorIn(el: Element, set: Set<Element>): boolean {
  for (let p = el.parentElement; p; p = p.parentElement) if (set.has(p)) return true;
  return false;
}

function rectOf(seg: Segment, applied?: Applied): DOMRect {
  const nodes = applied?.current ?? seg.nodes;
  if (nodes.length === seg.parent.childNodes.length) return seg.parent.getBoundingClientRect();
  const range = document.createRange();
  range.setStartBefore(nodes[0]!);
  range.setEndAfter(nodes.at(-1)!);
  return range.getBoundingClientRect();
}

function keepReadingPosition(segments: Segment[], rect: (s: Segment) => DOMRect, write: () => void) {
  const anchor = readingAnchor(segments, rect);
  const before = anchor && rect(anchor).top;
  write();
  if (!anchor || before === undefined) return;
  const scroller = scrollerOf(anchor.parent);
  let expected = scroller.scrollTop;
  const correct = () => {
    if (Math.abs(scroller.scrollTop - expected) > 1) return false;
    const delta = rect(anchor).top - before;
    if (Math.abs(delta) >= 1) scroller.scrollBy({ top: delta, behavior: "instant" });
    expected = scroller.scrollTop;
    return true;
  };
  correct();
  // Fallback fonts and late layout can still move text after this write; follow them briefly
  // unless the reader scrolls in the meantime.
  for (const ms of [50, 200, 600]) setTimeout(correct, ms);
}

// The paragraph the reader is on: in the main text column, nearest the upper-third reading line.
function readingAnchor(segments: Segment[], rect: (s: Segment) => DOMRect): Segment | undefined {
  const visible = segments
    .map((s) => ({ s, r: rect(s) }))
    .filter(({ r }) => r.height > 0 && r.bottom > 0 && r.top < innerHeight)
    .filter(({ s }) => scrollsWithPage(s.parent));
  const main = visible.reduce<(typeof visible)[number] | undefined>((a, b) => (!a || b.s.source.length > a.s.source.length ? b : a), undefined);
  if (!main) return undefined;
  const line = innerHeight / 3;
  const scroller = scrollerOf(main.s.parent);
  const column = visible.filter(({ s, r }) => Math.abs(r.left - main.r.left) < 48 && scrollerOf(s.parent) === scroller);
  return column.reduce((a, b) => (Math.abs(b.r.top - line) < Math.abs(a.r.top - line) ? b : a)).s;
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

function chunk(ids: number[], first: number, sizeOf: (id: number) => number, maxChars: number, maxCount: number): number[][] {
  const out = first ? [ids.slice(0, first)] : [];
  let current: number[] = [];
  let chars = 0;
  for (const id of ids.slice(first)) {
    if (current.length && (chars + sizeOf(id) > maxChars || current.length >= maxCount)) {
      out.push(current);
      current = [];
      chars = 0;
    }
    current.push(id);
    chars += sizeOf(id);
  }
  if (current.length) out.push(current);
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
