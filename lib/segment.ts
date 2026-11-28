import { stripMarkup, type SlotCounts } from "./markup";

// A segment is a run of child nodes of one block element, translated as a unit.
// Usually the run is all of the block's children; a very long block made of
// <br><br>-separated paragraphs is split into one segment per paragraph.
export interface Segment {
  id: number;
  parent: HTMLElement;
  nodes: Node[];
  source: string;
  wrappers: Element[];
  atoms: Node[];
}

type Role = "skip" | "atom" | "wrapper" | "block";

const SKIP_TAGS = new Set([
  "SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "TEXTAREA", "INPUT", "SELECT", "OPTION",
  "SVG", "CANVAS", "IFRAME", "VIDEO", "AUDIO", "OBJECT", "EMBED", "HEAD",
]);
const ATOM_TAGS = new Set([
  "CODE", "KBD", "SAMP", "VAR", "PRE", "IMG", "PICTURE", "BR", "WBR", "MATH", "MJX-CONTAINER",
]);
const UNTRANSLATABLE = ".katex,[translate='no'],.notranslate,[contenteditable=''],[contenteditable='true'],[data-mt-ui]";
const SPLIT_ABOVE_CHARS = 1500;

export const UI_ATTR = "data-mt-ui";

export function roleOf(el: Element): Role {
  if (SKIP_TAGS.has(el.tagName.toUpperCase())) return "skip";
  if (ATOM_TAGS.has(el.tagName.toUpperCase()) || el.matches(UNTRANSLATABLE)) return "atom";
  const cs = getComputedStyle(el);
  const display = cs.display;
  if (display === "none") return "skip";
  if (/(^|,)\s*(monospace|ui-monospace)\s*$/i.test(cs.fontFamily) || /mono|courier|consolas|menlo/i.test(cs.fontFamily.split(",")[0] ?? "")) return "atom";
  if (display === "inline" || display === "inline-block" || display === "contents") return "wrapper";
  return "block";
}

export interface Collect {
  isTargetText: (text: string) => boolean;
  firstId: number;
  /** Takes the root's own text too when the root is itself a block. */
  includeRoot?: boolean;
  accept?: (run: Run) => boolean;
}

export function collectSegments(root: ParentNode, opts: Collect): Segment[] {
  const found: Segment[] = [];
  const take = (block: HTMLElement) => {
    for (const run of paragraphRuns(block)) {
      if (opts.accept && !opts.accept(run)) continue;
      const seg = serialize(run.parent, run.nodes, opts.firstId + found.length);
      if (seg && !opts.isTargetText(stripMarkup(seg.source))) found.push(seg);
    }
  };
  const visit = (parent: ParentNode) => {
    for (const child of parent.children) {
      const role = roleOf(child);
      if (role === "skip" || role === "atom") continue;
      if (role === "block" && child instanceof HTMLElement) take(child);
      visit(child);
      if (child.shadowRoot) visit(child.shadowRoot);
    }
  };
  if (opts.includeRoot && root instanceof HTMLElement) {
    const role = roleOf(root);
    if (role === "skip" || role === "atom") return found;
    if (role === "block") take(root);
  }
  visit(root);
  return found;
}

/** The block whose text holds this node; null inside code, hidden or untranslatable content. */
export function blockOf(node: Node): HTMLElement | null {
  let block: HTMLElement | null = null;
  for (let el = node instanceof Element ? node : node.parentElement; el && el !== document.documentElement; el = el.parentElement) {
    const role = roleOf(el);
    if (role === "skip" || role === "atom") return null;
    if (!block && role === "block" && el instanceof HTMLElement) block = el;
  }
  return block;
}

export interface Run {
  parent: HTMLElement;
  nodes: Node[];
}

function paragraphRuns(block: HTMLElement): Run[] {
  const children = [...block.childNodes];
  if ((block.textContent?.length ?? 0) < SPLIT_ABOVE_CHARS) return [{ parent: block, nodes: children }];
  const runs: Node[][] = [[]];
  for (let i = 0; i < children.length; i++) {
    const node = children[i]!;
    const nextBr = isBr(node) ? nextNonBlank(children, i + 1) : undefined;
    if (nextBr !== undefined && isBr(children[nextBr]!)) {
      runs.push([]);
      i = nextBr;
      continue;
    }
    runs.at(-1)!.push(node);
  }
  return runs.filter((r) => r.length).flatMap((nodes) => {
    const meaningful = nodes.filter((n) => n.nodeType !== Node.TEXT_NODE || n.nodeValue!.trim());
    const only = meaningful[0];
    const longWrapper = meaningful.length === 1 && only instanceof HTMLElement && roleOf(only) === "wrapper" && (only.textContent?.length ?? 0) >= SPLIT_ABOVE_CHARS;
    return longWrapper ? paragraphRuns(only) : [{ parent: block, nodes }];
  });
}

function isBr(node: Node): boolean {
  return node instanceof Element && node.tagName === "BR";
}

function nextNonBlank(nodes: Node[], from: number): number | undefined {
  for (let i = from; i < nodes.length; i++) {
    const n = nodes[i]!;
    if (n.nodeType !== Node.TEXT_NODE || n.nodeValue!.trim()) return i;
  }
  return undefined;
}

function serialize(parent: HTMLElement, nodes: Node[], id: number): Segment | null {
  const wrappers: Element[] = [];
  const atoms: Node[] = [];
  let hasText = false;

  const write = (list: Iterable<Node>): string => {
    let out = "";
    for (const node of list) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.nodeValue!.replace(/\s+/g, " ");
        if (/\p{L}/u.test(text)) hasText = true;
        out += text;
      } else if (node instanceof Element) {
        const role = roleOf(node);
        if (role === "wrapper") {
          wrappers.push(node);
          const n = wrappers.length;
          out += `<g${n}>${write(node.childNodes)}</g${n}>`;
        } else {
          atoms.push(node);
          out += `<x${atoms.length}/>`;
        }
      }
    }
    return out;
  };

  const source = write(nodes).trim();
  if (!hasText) return null;
  return { id, parent, nodes, source, wrappers, atoms };
}

export function slotCounts(seg: Segment): SlotCounts {
  return { g: seg.wrappers.length, x: seg.atoms.length };
}
