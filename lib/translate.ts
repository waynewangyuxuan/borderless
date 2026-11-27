import Anthropic from "@anthropic-ai/sdk";
import type { PageDoc, TranslateEvent, TranslateRequest } from "./protocol";
import type { Settings } from "./settings";
import { isValidTranslation } from "./markup";
import { SegmentStream } from "./stream";

function systemPrompt(lang: string): string {
  return `You translate web pages into ${lang} for a reader who wants to read quickly in their own language.

The page is given in full as numbered segments <s id="N">…</s>, in reading order. Use the whole page as context so each translation fits its surroundings and the same term is rendered the same way everywhere.

How to translate:
- Translate every requested segment completely and naturally, the way a native ${lang} technical writer would write it. Never summarize, merge or skip.
- When the source is English, keep technical terms in English (API and library names, protocols, and jargon that ${lang} engineers normally leave untranslated). Translate ordinary words.
- When the source is another language, use the most common ${lang} rendering of each term; if there is none, pick one rendering from context and use it consistently.
- Keep names of people, organizations, products, projects and models, and anything that looks like code, exactly as written.
- A segment that is already in ${lang}, or is only a name, number or code, comes back unchanged.

Inline tags:
- <gN>…</gN> wraps formatted text such as a link or bold words. Keep each one exactly once with the same N, around the words that correspond to it; move it to wherever those words fall in ${lang} word order.
- <xN/> stands for content that is not translated (code, images, nested blocks). Keep each one exactly once with the same N, at the matching position.

Reply with one line per requested segment, in the order requested, and nothing else:
<t id="N">translation</t>`;
}

function pageText(page: PageDoc): string {
  const body = page.segments.map((s) => `<s id="${s.id}">${s.source}</s>`).join("\n");
  return `<page title="${page.title.replace(/"/g, "'")}" url="${page.url}">\n${body}\n</page>`;
}

function usesServerFallback(model: string): boolean {
  return /^claude-(opus-5|fable-5|sonnet-5-5)/.test(model);
}

async function cacheKeys(model: string, lang: string, sources: string[]): Promise<string[]> {
  return Promise.all(
    sources.map(async (s) => {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${model}\n${lang}\n${s}`));
      return "t:" + [...new Uint8Array(digest).slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
    }),
  );
}

export async function translate(
  req: TranslateRequest,
  settings: Settings,
  emit: (e: TranslateEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const sourceById = new Map(req.page.segments.map((s) => [s.id, s.source]));
  const keys = await cacheKeys(settings.model, settings.target.code, req.ids.map((id) => sourceById.get(id) ?? ""));
  const keyById = new Map(req.ids.map((id, i) => [id, keys[i]!]));
  const cached = await browser.storage.local.get(keys);

  let missing: number[] = [];
  for (const id of req.ids) {
    const hit = cached[keyById.get(id)!];
    if (typeof hit === "string") emit({ type: "segment", id, text: hit });
    else missing.push(id);
  }
  if (!missing.length) return emit({ type: "done" });
  if (!settings.apiKey) return emit({ type: "error", message: "请先在设置里填写 Claude API key" });

  const client = new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true });
  const page = pageText(req.page);

  const ATTEMPTS = 2;
  for (let attempt = 0; attempt < ATTEMPTS && missing.length; attempt++) {
    const wanted = new Set(missing);
    const started = performance.now();
    let firstAt: number | undefined;
    const stream = client.beta.messages.stream(
      {
        model: settings.model,
        max_tokens: 64000,
        output_config: { effort: "low" },
        system: systemPrompt(settings.target.name),
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: page, cache_control: { type: "ephemeral" } },
              { type: "text", text: `Translate these segments: ${missing.join(", ")}` },
            ],
          },
        ],
        ...(usesServerFallback(settings.model)
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
          : {}),
      },
      { signal },
    );

    const parser = new SegmentStream();
    for await (const event of stream) {
      if (event.type !== "content_block_delta" || event.delta.type !== "text_delta") continue;
      for (const t of parser.push(event.delta.text)) {
        if (!wanted.has(t.id)) continue;
        const valid = isValidTranslation(sourceById.get(t.id) ?? "", t.text);
        if (!valid && attempt < ATTEMPTS - 1) continue;
        wanted.delete(t.id);
        firstAt ??= performance.now() - started;
        emit({ type: "segment", id: t.id, text: t.text });
        if (valid) void browser.storage.local.set({ [keyById.get(t.id)!]: t.text });
      }
    }
    const final = await stream.finalMessage();
    const u = final.usage;
    console.info(
      `[mytranslator] ${missing.length} segments: first ${Math.round(firstAt ?? -1)}ms, done ${Math.round(performance.now() - started)}ms, ` +
        `in ${u.input_tokens} cache-read ${u.cache_read_input_tokens ?? 0} cache-write ${u.cache_creation_input_tokens ?? 0} out ${u.output_tokens}`,
    );
    if (final.stop_reason === "refusal") return emit({ type: "error", message: "Claude 拒绝翻译这部分内容" });
    missing = [...wanted];
  }
  if (missing.length) return emit({ type: "error", message: `${missing.length} 段没有返回译文` });
  emit({ type: "done" });
}

export async function testKey(apiKey: string, model: string): Promise<void> {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  await client.models.retrieve(model);
}
