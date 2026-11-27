import { MarkupError, parseMarkup, stripMarkup, type Markup } from "./markup";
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

type SavedStyle = Pick<CSSStyleDeclaration, "fontFamily" | "letterSpacing" | "fontStyle">;

export interface Applied {
  original: Node[];
  style: SavedStyle;
  exact: boolean;
}

export function applyTranslation(seg: Segment, translation: string, lang: string): Applied {
  const original = [...seg.block.childNodes];
  let exact = true;
  let nodes: Node[];
  const clones: HTMLElement[] = [];
  try {
    nodes = build(parseMarkup(translation, slotCounts(seg)), seg, clones);
  } catch (err) {
    if (!(err instanceof MarkupError)) throw err;
    exact = false;
    nodes = [document.createTextNode(stripMarkup(translation) + " "), ...seg.atoms];
  }
  const style = adaptStyle(seg.block, lang);
  seg.block.replaceChildren(...nodes);
  for (const el of clones) {
    if (getComputedStyle(el).fontStyle === "italic") el.style.fontStyle = "normal";
  }
  return { original, style, exact };
}

export function restoreOriginal(seg: Segment, applied: Applied) {
  seg.block.replaceChildren(...applied.original);
  Object.assign(seg.block.style, applied.style);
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

function adaptStyle(block: HTMLElement, lang: string): SavedStyle {
  const saved = { fontFamily: block.style.fontFamily, letterSpacing: block.style.letterSpacing, fontStyle: block.style.fontStyle };
  const cs = getComputedStyle(block);
  const stacks = CJK_STACKS[lang];
  if (stacks) {
    const families = cs.fontFamily.split(",").map((f) => f.trim()).filter(Boolean);
    const named = families.filter((f) => !GENERIC.test(f.replace(/["']/g, "")));
    const serif = families.some((f) => /^serif$/i.test(f)) || SERIF_NAMES.test(named[0] ?? "") && !/sans/i.test(named[0] ?? "");
    block.style.fontFamily = [...named, serif ? stacks.serif : stacks.sans].join(", ");
  }
  if (parseFloat(cs.letterSpacing) < 0) block.style.letterSpacing = "normal";
  if (cs.fontStyle === "italic") block.style.fontStyle = "normal";
  return saved;
}
