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
  | { kind: "translate"; page: PageDoc; ids: number[] }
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
  error?: string;
}

export type TabMessage = { type: "toggle" } | { type: "status" };

export type WorkerMessage =
  | { type: "test-key"; provider: "deepseek" | "claude"; apiKey: string }
  | { type: "tab"; tabId: number; msg: TabMessage }
  | { type: "auto-sites" };

export type TestKeyResult = { ok: true } | { ok: false; message: string };
