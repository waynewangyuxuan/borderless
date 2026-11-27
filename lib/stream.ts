// Incremental parser for the model's reply: one `<t id="N">…</t>` per segment.
// Feed text deltas as they stream; completed segments come out immediately.

export interface Translated {
  id: number;
  text: string;
}

const ENTRY = /<t id="(\d+)">([\s\S]*?)<\/t>/g;

export class SegmentStream {
  private buffer = "";

  push(delta: string): Translated[] {
    this.buffer += delta;
    const out: Translated[] = [];
    let consumed = 0;
    for (const m of this.buffer.matchAll(ENTRY)) {
      out.push({ id: Number(m[1]), text: m[2]!.trim() });
      consumed = m.index + m[0].length;
    }
    this.buffer = this.buffer.slice(consumed);
    return out;
  }
}
