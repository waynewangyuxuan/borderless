export const TRANSLATE_PORT = "translate";

export interface SourceSegment {
  id: number;
  source: string;
}

export interface PageDoc {
  url: string;
  title: string;
  segments: SourceSegment[];
}

export type WorkRequest =
  | { kind: "translate"; page: PageDoc; ids: number[]; screen?: boolean }
  | { kind: "review"; page: PageDoc; ids: number[]; translations: Record<number, string> };

export type TranslateEvent =
  | { type: "segment"; id: number; text: string; reviewed: boolean }
  | { type: "done" }
  | { type: "error"; message: string };

export type PageState = "off" | "translating" | "reviewing" | "done" | "error";

export interface PageStatus {
  state: PageState;
  done: number;
  total: number;
  /** Images whose text is being read; they finish after the page text, as they come into view. */
  images: { done: number; total: number };
  error?: string;
}

/** A region of the visible tab, in CSS pixels. */
export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImageText {
  source: string;
  text: string;
}

export type CaptureResult = { ok: true; jpeg: string } | { ok: false; message: string };
export type ImageResult = { ok: true; blocks: ImageText[] } | { ok: false; message: string };

export type TabMessage = { type: "toggle" } | { type: "status" };

export type WorkerMessage =
  | { type: "test-key"; provider: "deepseek" | "claude"; apiKey: string }
  | { type: "tab"; tabId: number; msg: TabMessage }
  | { type: "auto-sites" }
  | { type: "capture"; crop: Crop; ratio: number }
  | { type: "image"; src: string; jpeg: string }
  | { type: "offer-auto"; host: string };

export type TestKeyResult = { ok: true } | { ok: false; message: string };
