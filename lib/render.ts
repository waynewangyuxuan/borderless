import { MarkupError, parseMarkup, type Markup } from "./markup";
import { slotCounts, type Segment } from "./segment";

const CJK_STACKS: Record<string, { sans: string; serif: string }> = {
  "zh-CN": {
    sans: '"PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif',
    serif: '"Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", SimSun, serif',
  },
  "zh-TW": {
    sans: '"PingFang TC", "Noto Sans CJK TC", "Microsoft JhengHei", sans-serif',
    serif: '"Songti TC", "Noto Serif CJK TC", PMingLiU, serif',
  },
  ja: {
    sans: '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans CJK JP", Meiryo, sans-serif',
    serif: '"Hiragino Mincho ProN", "Noto Serif CJK JP", "Yu Mincho", serif',
  },
  ko: {
    sans: '"Apple SD Gothic Neo", "Noto Sans CJK KR", "Malgun Gothic", sans-serif',
    serif: '"AppleMyungjo", "Noto Serif CJK KR", Batang, serif',
  },
};
const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+)$/i;
const SERIF_NAMES = /serif|georgia|times|charter|lora|spectral|garamond|merriweather|tiempos|palatino|cambria|baskerville|minion/i;

export interface Applied {
  current: Node[];
  wrapperChildren: Node[][];
}

export type SavedStyle = string | null;

// Returns null when the translation's tags don't match the segment: the segment
// stays in the original language rather than losing a link or a code span.
export function applyTranslation(seg: Segment, translation: string): Applied | null {
  let markup: Markup[];
  try {
    markup = parseMarkup(translation, slotCounts(seg));
  } catch (err) {
    if (err instanceof MarkupError) return null;
    throw err;
  }
  const wrapperChildren = seg.wrappers.map((w) => [...w.childNodes]);
  const marker = document.createComment("");
  seg.parent.insertBefore(marker, seg.nodes[0]!);
  const clones: HTMLElement[] = [];
  const current = build(markup, seg, clones);
  for (const node of seg.nodes) if (node.parentNode === seg.parent) seg.parent.removeChild(node);
  marker.replaceWith(...current);
  for (const el of clones) {
    if (getComputedStyle(el).fontStyle === "italic") el.style.fontStyle = "normal";
  }
  return { current, wrapperChildren };
}

export function restoreOriginal(seg: Segment, applied: Applied) {
  const marker = document.createComment("");
  seg.parent.insertBefore(marker, applied.current[0] ?? null);
  for (const node of applied.current) if (node.parentNode === seg.parent) seg.parent.removeChild(node);
  const atoms = new Set(seg.atoms);
  seg.wrappers.forEach((w, i) => w.replaceChildren(...rejoin(applied.wrapperChildren[i]!, [...w.childNodes], atoms)));
  marker.replaceWith(...seg.nodes);
}

/**
 * A wrapper's children once its atoms come back from the translation. Everything else that
 * changed meanwhile was the page's doing and stays: what it removed stays gone, what it added stays.
 */
export function rejoin(before: Node[], now: Node[], atoms: Set<Node>): Node[] {
  const had = new Set(before);
  const present = new Set(now);
  const out: Node[] = [];
  let i = 0;
  const takeAddedUntil = (stop?: Node) => {
    for (; i < now.length && now[i] !== stop; i++) if (!had.has(now[i]!)) out.push(now[i]!);
  };
  for (const node of before) {
    if (atoms.has(node)) out.push(node);
    else if (present.has(node)) {
      takeAddedUntil(node);
      out.push(node);
      i++;
    }
  }
  takeAddedUntil();
  return out;
}

function build(markup: Markup[], seg: Segment, clones: HTMLElement[]): Node[] {
  return markup.map((m) => {
    if (typeof m === "string") return document.createTextNode(m);
    if (m.kind === "x") return seg.atoms[m.n - 1]!;
    const wrapper = seg.wrappers[m.n - 1]!.cloneNode(false) as HTMLElement;
    clones.push(wrapper);
    wrapper.append(...build(m.children, seg, clones));
    return wrapper;
  });
}

export function adaptStyle(block: HTMLElement, lang: string): SavedStyle {
  const saved = block.getAttribute("style");
  const cs = getComputedStyle(block);
  const stacks = CJK_STACKS[lang];
  if (stacks) {
    const families = cs.fontFamily.split(",").map((f) => f.trim()).filter(Boolean);
    const named = families.filter((f) => !GENERIC.test(f.replace(/["']/g, "")));
    const first = named[0] ?? "";
    const serif = families.some((f) => /^serif$/i.test(f)) || (SERIF_NAMES.test(first) && !/sans/i.test(first));
    block.style.fontFamily = [...named, serif ? stacks.serif : stacks.sans].join(", ");
  }
  if (parseFloat(cs.letterSpacing) < 0) block.style.letterSpacing = "normal";
  if (cs.fontStyle === "italic") block.style.fontStyle = "normal";
  return saved;
}

export function restoreStyle(block: HTMLElement, saved: SavedStyle) {
  if (saved === null) block.removeAttribute("style");
  else block.setAttribute("style", saved);
}
