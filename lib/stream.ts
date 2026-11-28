// Incremental parser for the model's reply: `<t id="N">…</t>` per translated segment, and
// `<keep ids="40-75,80"/>` for segments that stay as written. Feed text deltas as they
// stream; completed entries come out immediately.

export interface Translated {
  id: number;
  /** null: the model chose to keep the segment as written. */
  text: string | null;
}

const ENTRY = /<t id="(\d+)">([\s\S]*?)<\/t>|<keep ids="([\d,\s\-–]*)"\s*\/>/g;
const MAX_RANGE = 5000;

export class SegmentStream {
  private buffer = "";

  /** Characters received but not yet part of a complete entry. */
  get pending(): number {
    return this.buffer.length;
  }

  tail(n: number): string {
    return this.buffer.slice(-n);
  }

  push(delta: string): Translated[] {
    this.buffer += delta;
    const out: Translated[] = [];
    let consumed = 0;
    for (const m of this.buffer.matchAll(ENTRY)) {
      if (m[3] === undefined) out.push({ id: Number(m[1]), text: m[2]!.trim() });
      else for (const id of expandIds(m[3])) out.push({ id, text: null });
      consumed = m.index + m[0].length;
    }
    this.buffer = this.buffer.slice(consumed);
    return out;
  }
}

export function expandIds(list: string): number[] {
  const ids: number[] = [];
  for (const part of list.split(",")) {
    const [a, b] = part.split(/[-–]/).map((n) => Number(n.trim()));
    if (!Number.isInteger(a)) continue;
    const end = Number.isInteger(b) && b! >= a! && b! - a! < MAX_RANGE ? b! : a!;
    for (let id = a!; id <= end; id++) ids.push(id);
  }
  return ids;
}
