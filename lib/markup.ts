// A segment travels to the model as text with two kinds of placeholder:
//   <gN>…</gN>  an inline element that wraps translatable text (a link, bold, …)
//   <xN/>       something that must come back untouched (inline code, an image, a nested block)
// N is 1-based and unique per kind within one segment.

export type Markup = string | { kind: "g"; n: number; children: Markup[] } | { kind: "x"; n: number };

export interface SlotCounts {
  g: number;
  x: number;
}

const TOKEN = /<g(\d+)>|<\/g(\d+)>|<x(\d+)\s*\/>/g;

export function parseMarkup(text: string, expected: SlotCounts): Markup[] {
  const root: Markup[] = [];
  const stack: { n: number; children: Markup[] }[] = [];
  const seen = { g: new Set<number>(), x: new Set<number>() };
  let at = 0;
  const top = () => stack.at(-1)?.children ?? root;

  for (const m of text.matchAll(TOKEN)) {
    if (m.index > at) top().push(text.slice(at, m.index));
    at = m.index + m[0].length;
    const [, open, close, atom] = m;
    if (open) {
      const n = Number(open);
      claim(seen.g, n, expected.g, "g");
      stack.push({ n, children: [] });
    } else if (close) {
      const frame = stack.pop();
      if (!frame || frame.n !== Number(close)) throw new MarkupError(`unbalanced </g${close}>`);
      top().push({ kind: "g", n: frame.n, children: frame.children });
    } else {
      const n = Number(atom);
      claim(seen.x, n, expected.x, "x");
      top().push({ kind: "x", n });
    }
  }
  if (at < text.length) top().push(text.slice(at));
  if (stack.length) throw new MarkupError(`unclosed <g${stack.at(-1)!.n}>`);
  if (seen.g.size !== expected.g || seen.x.size !== expected.x) {
    throw new MarkupError(`expected ${expected.g} g and ${expected.x} x tags, got ${seen.g.size} and ${seen.x.size}`);
  }
  return root;
}

function claim(seen: Set<number>, n: number, max: number, kind: string) {
  if (n < 1 || n > max) throw new MarkupError(`unknown <${kind}${n}>`);
  if (seen.has(n)) throw new MarkupError(`duplicate <${kind}${n}>`);
  seen.add(n);
}

export class MarkupError extends Error {}

export function stripMarkup(text: string): string {
  return text.replace(TOKEN, "");
}

export function slotsIn(source: string): SlotCounts {
  const g = new Set<string>();
  const x = new Set<string>();
  for (const m of source.matchAll(TOKEN)) {
    if (m[1]) g.add(m[1]);
    if (m[3]) x.add(m[3]);
  }
  return { g: g.size, x: x.size };
}

export function isValidTranslation(source: string, translation: string): boolean {
  try {
    parseMarkup(translation, slotsIn(source));
    return true;
  } catch (err) {
    if (err instanceof MarkupError) return false;
    throw err;
  }
}
