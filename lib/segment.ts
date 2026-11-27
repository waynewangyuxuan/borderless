import { stripMarkup, type SlotCounts } from "./markup";

// A segment is one block element whose own inline content gets translated as a unit.
export interface Segment {
  id: number;
  block: HTMLElement;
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

export const UI_ATTR = "data-mt-ui";

export function roleOf(el: Element): Role {
  if (SKIP_TAGS.has(el.tagName.toUpperCase())) return "skip";
  if (ATOM_TAGS.has(el.tagName.toUpperCase()) || el.matches(UNTRANSLATABLE)) return "atom";
  const display = getComputedStyle(el).display;
  if (display === "none") return "skip";
  if (display === "inline" || display === "inline-block" || display === "contents") return "wrapper";
  return "block";
}

export function collectSegments(root: ParentNode, isTargetText: (text: string) => boolean): Segment[] {
  const found: Segment[] = [];
  const visit = (parent: ParentNode) => {
    for (const child of parent.children) {
      const role = roleOf(child);
      if (role === "skip" || role === "atom") continue;
      if (role === "block" && child instanceof HTMLElement) {
        const seg = serialize(child, found.length + 1);
        if (seg && !isTargetText(stripMarkup(seg.source))) found.push(seg);
      }
      visit(child);
      if (child.shadowRoot) visit(child.shadowRoot);
    }
  };
  visit(root);
  return found;
}

function serialize(block: HTMLElement, id: number): Segment | null {
  const wrappers: Element[] = [];
  const atoms: Node[] = [];
  let hasText = false;

  const write = (parent: Node): string => {
    let out = "";
    for (const node of parent.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.nodeValue!.replace(/\s+/g, " ");
        if (/\p{L}/u.test(text)) hasText = true;
        out += text;
      } else if (node instanceof Element) {
        const role = roleOf(node);
        if (role === "wrapper") {
          wrappers.push(node);
          const n = wrappers.length;
          out += `<g${n}>${write(node)}</g${n}>`;
        } else {
          atoms.push(node);
          out += `<x${atoms.length}/>`;
        }
      }
    }
    return out;
  };

  const source = write(block).trim();
  if (!hasText) return null;
  return { id, block, source, wrappers, atoms };
}

export function slotCounts(seg: Segment): SlotCounts {
  return { g: seg.wrappers.length, x: seg.atoms.length };
}
