import Anthropic from "@anthropic-ai/sdk";
import { briefInstruction, parseBrief, type Brief } from "./brief";
import { applyEdits, applyTerms, type Corrections, type Edit } from "./corrections";
import { isValidTranslation, stripMarkup } from "./markup";
import type { PageDoc, TranslateEvent } from "./protocol";
import { PROVIDER_NAMES, missingKey, providerOf, reviews, type Provider, type Settings } from "./settings";
import { SegmentStream } from "./stream";
import { polish } from "./typography";

type Emit = (e: TranslateEvent) => void;

interface CacheEntry {
  t: string;
  r: string;
}

// How engineers writing in each language treat technical terms from English.
const TERM_HABITS: Record<string, string> = {
  "zh-CN": "Chinese engineers leave most technical jargon in English (agent, prompt, token, embedding, benchmark, fine-tuning, API terms) and translate ordinary words.",
  "zh-TW": "Chinese engineers leave most technical jargon in English (agent, prompt, token, embedding, benchmark, fine-tuning, API terms) and translate ordinary words.",
  ja: "Japanese engineers write established terms in katakana or kanji (エージェント, プロンプト, トークン, 埋め込み) and keep product, library and API names in Latin script.",
  ko: "Korean engineers write established terms in Hangul (에이전트, 프롬프트, 토큰) and keep product, library and API names in Latin script.",
};

const RULES = (lang: string, code: string) => `How to translate:
- Translate every requested segment completely and naturally, the way a native ${lang} technical writer would write it. Never summarize, merge or skip.
- Terms: ${TERM_HABITS[code] ?? `Follow how ${lang} engineers actually write each term.`} When unsure, keep the source term: an untranslated term reads better than a forced or invented translation.
- Render each term one way across the whole page.
- When the source is not English, use the most common ${lang} rendering of each term; if there is none, pick one rendering from context and keep it.
- Keep names of people, organizations, products, projects and models, and anything that looks like code, exactly as written.
- A segment with nothing to translate stays as written: already in ${lang}, or only names, titles of cited works, numbers, file names or code. Decide by what a ${lang} reader needs, and keep a segment rather than copy it out.

Inline tags:
- <gN>…</gN> wraps formatted text such as a link or bold words. Keep each one exactly once with the same N, around the words that correspond to it; move it to wherever those words fall in ${lang} word order.
- <xN/> stands for content that is not translated (code, images, nested blocks). Keep each one exactly once with the same N, at the matching position.`;

function translatorPrompt(lang: string, code: string): string {
  return `You translate web pages into ${lang} for a reader who wants to read quickly in their own language.

The page is given in full as numbered segments <s id="N">…</s>, in reading order. Use the whole page as context so each translation fits its surroundings and the same term is rendered the same way everywhere.

${RULES(lang, code)}

A brief for this page may follow the page. It describes the page and how its terms are handled; follow its tendency for terms it does not list.

Reply with one line per requested segment, in the order requested, and nothing else:
<t id="N">translation</t>
For segments that stay as written, do not repeat them; list them instead, with ranges for consecutive ids:
<keep ids="40-75,80"/>`;
}

function reviewerPrompt(lang: string, code: string): string {
  return `You are the reviewing editor for a machine translation of a web page into ${lang}. The page source comes first as numbered segments, then the current translations. Find what a careful bilingual reader would fix and return it as exact, minimal edits. Do not retranslate segments that are fine.

The translator was told:
${RULES(lang, code)}

Fix: mistranslations, omissions and additions; wrong numbers or names; terms the rules say to keep in English that were translated; one term rendered different ways across the page; names translated that should stay as written; phrasing so unnatural it slows reading.
Leave alone: acceptable stylistic choices, and punctuation or spacing between scripts (fixed automatically afterwards).

Return JSON:
- terms: page-wide rules. "variants" are exact strings that appear in the translations and should all become "use". Only phrases that mean the same thing everywhere on this page, never single characters.
- edits: "id" of a segment under review, "find" an exact substring of its current translation (short, but unique within it), "replace" the corrected text. Keep every <gN>, </gN> and <xN/> intact.
Return empty lists when nothing needs fixing.`;
}

const REVIEW_SCHEMA = {
  type: "object",
  properties: {
    terms: {
      type: "array",
      items: {
        type: "object",
        properties: { variants: { type: "array", items: { type: "string" } }, use: { type: "string" } },
        required: ["variants", "use"],
        additionalProperties: false,
      },
    },
    edits: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "integer" }, find: { type: "string" }, replace: { type: "string" } },
        required: ["id", "find", "replace"],
        additionalProperties: false,
      },
    },
  },
  required: ["terms", "edits"],
  additionalProperties: false,
};

function pageText(page: PageDoc): string {
  const body = page.segments.map((s) => `<s id="${s.id}">${s.source}</s>`).join("\n");
  return `<page title="${page.title.replace(/"/g, "'")}" url="${page.url}">\n${body}\n</page>`;
}

function fallbackOptions(model: string) {
  return /^claude-(opus-5|fable-5|sonnet-5-5)/.test(model)
    ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
    : {};
}

function logUsage(what: string, started: number, u: Anthropic.Beta.BetaUsage, extra = "") {
  console.info(
    `[borderless] ${what}: done ${Math.round(performance.now() - started)}ms${extra}, ` +
      `in ${u.input_tokens} cache-read ${u.cache_read_input_tokens ?? 0} cache-write ${u.cache_creation_input_tokens ?? 0} out ${u.output_tokens}`,
  );
}

async function cacheKey(settings: Settings, source: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${settings.translator}\n${settings.target.code}\n${source}`));
  return "t:" + [...new Uint8Array(digest).slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function store(key: string, entry: CacheEntry) {
  void browser.storage.local.set({ [key]: entry });
}

const briefs = new Map<string, Promise<Brief | null>>();

/** Unparsed reply text this long means the model is no longer producing entries. */
const RUNAWAY_CHARS = 12_000;

function streamerFor(page: PageDoc, settings: Settings, signal: AbortSignal): Streamer {
  return providerOf(settings.translator) === "deepseek" ? deepseekStreamer(page, settings, signal) : claudeStreamer(page, settings, signal);
}

function briefKey(page: PageDoc, settings: Settings): string {
  return `${settings.translator}\n${settings.target.code}\n${page.url}`;
}

/**
 * One brief per page, shared by its batches. It reads the page with the translator's own
 * prefix, so it also puts the page in the provider's prompt cache for the batches after it.
 * It has its own abort: the batch that started it may finish first.
 */
function briefFor(page: PageDoc, settings: Settings): { brief: Promise<Brief | null>; first: boolean } {
  const key = briefKey(page, settings);
  const known = briefs.get(key);
  if (known) return { brief: known, first: false };
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 60_000);
  const brief = (async () => {
    let text = "";
    for await (const delta of streamerFor(page, settings, abort.signal)(briefInstruction(settings.target.name), "brief", () => undefined, () => {}, 1500)) text += delta;
    const parsed = parseBrief(text);
    console.info(`[borderless] brief (${parsed.fixes.length} fixes): ${parsed.text.replace(/\n/g, " | ")}`);
    return parsed;
  })()
    .catch((err) => {
      console.info(`[borderless] brief failed: ${err}`);
      return null;
    })
    .finally(() => clearTimeout(timer));
  briefs.set(key, brief);
  setTimeout(() => briefs.delete(key), 10 * 60 * 1000);
  return { brief, first: true };
}

function translateTask(ids: number[], brief: Brief | null): string {
  return `${brief ? `<brief>\n${brief.text}\n</brief>\n\n` : ""}Translate these segments: ${ids.join(", ")}`;
}

export async function translate(page: PageDoc, ids: number[], settings: Settings, emit: Emit, signal: AbortSignal, screen = false): Promise<void> {
  const sources = new Map(page.segments.map((s) => [s.id, s.source]));
  const keys = new Map(await Promise.all(ids.map(async (id) => [id, await cacheKey(settings, sources.get(id) ?? "")] as const)));
  const cached = await browser.storage.local.get([...keys.values()]);

  let missing: number[] = [];
  for (const id of ids) {
    const hit = cached[keys.get(id)!] as CacheEntry | undefined;
    if (hit?.t) emit({ type: "segment", id, text: hit.t, reviewed: reviews(settings) && hit.r === settings.reviewer });
    else missing.push(id);
  }
  // A segment stays as written when it has nothing to translate.
  const keep = (id: number) => {
    const source = sources.get(id) ?? "";
    emit({ type: "segment", id, text: source, reviewed: true });
    store(keys.get(id)!, { t: source, r: "" });
  };
  // Without a single letter (numbers, prices, symbols) there is nothing to ask the model.
  const letterless = missing.filter((id) => !/\p{L}/u.test(stripMarkup(sources.get(id) ?? "")));
  for (const id of letterless) keep(id);
  missing = missing.filter((id) => !letterless.includes(id));
  if (!missing.length) return emit({ type: "done" });
  const lacking = missingKey(settings);
  if (lacking) return emit({ type: "error", message: `请先在设置里填写 ${PROVIDER_NAMES[lacking]} API key` });

  // The batch that starts the brief goes on without it and the rest wait for it. The screen being read
  // never waits, nor starts a brief from its short context; both are fixed with the brief afterwards.
  const { brief, first } = screen ? { brief: null, first: true } : briefFor(page, settings);
  const known = first ? null : await brief;
  const stream = streamerFor(page, settings, signal);
  const sent = new Map<number, string>();
  const kept: number[] = [];

  const ATTEMPTS = 3;
  for (let attempt = 0; attempt < ATTEMPTS && missing.length; attempt++) {
    const wanted = new Set(missing);
    const started = performance.now();
    let firstAt: number | undefined;
    const parser = new SegmentStream();
    let refused = false;
    // A reply never needs much more than the source; the cap stops a model that loops.
    const sourceChars = missing.reduce((n, id) => n + (sources.get(id)?.length ?? 0), 0);
    const maxTokens = Math.min(64000, 1500 + Math.ceil(sourceChars * 1.5));
    for await (const delta of stream(translateTask(missing, known), `${missing.length} segments`, () => firstAt, () => (refused = true), maxTokens)) {
      if (parser.pending > RUNAWAY_CHARS) {
        console.info(`[borderless] stopped a runaway reply: …${parser.tail(300).replace(/\n/g, " ")}`);
        break;
      }
      for (const t of parser.push(delta)) {
        if (!wanted.has(t.id)) continue;
        if (t.text === null) {
          wanted.delete(t.id);
          kept.push(t.id);
          keep(t.id);
          continue;
        }
        const text = polish(t.text, settings.target.code);
        const valid = isValidTranslation(sources.get(t.id) ?? "", text);
        if (!valid && attempt < ATTEMPTS - 1) continue;
        wanted.delete(t.id);
        firstAt ??= performance.now() - started;
        emit({ type: "segment", id: t.id, text, reviewed: false });
        if (!valid) continue;
        store(keys.get(t.id)!, { t: text, r: "" });
        sent.set(t.id, text);
      }
    }
    if (refused) return emit({ type: "error", message: "Claude 拒绝翻译这部分内容" });
    if (wanted.size) console.info(`[borderless] attempt ${attempt + 1}: ${wanted.size}/${missing.length} not returned: ${[...wanted].slice(0, 30).join(",")} …${parser.tail(200).replace(/\n/g, " ")}`);
    missing = [...wanted];
  }
  if (missing.length === ids.length) return emit({ type: "error", message: "没有返回译文，请稍后重试" });
  // Segments the model kept skipping stay in the original language.
  for (const id of missing) emit({ type: "segment", id, text: sources.get(id) ?? "", reviewed: true });
  if (missing.length) console.info(`[borderless] ${missing.length} segments left in the original after ${ATTEMPTS} attempts`);
  logUnchanged(sent, kept, letterless, sources);
  const fix = screen ? briefs.get(briefKey(page, settings)) : first ? brief : null;
  if (fix) await fixWithBrief(await fix, sent, sources, keys, settings, emit);
  emit({ type: "done" });
}

/** Measurement: segments kept as written (by the model or for having no letters) and ones copied out anyway. */
function logUnchanged(sent: Map<number, string>, kept: number[], letterless: number[], sources: Map<number, string>) {
  const copied = [...sent].filter(([id, text]) => text === sources.get(id));
  const chars = (ids: number[]) => ids.reduce((n, id) => n + (sources.get(id)?.length ?? 0), 0);
  const sample = copied.slice(0, 8).map(([, t]) => t.slice(0, 40).replace(/\s+/g, " ")).join(" ¦ ");
  console.info(
    `[borderless] kept ${kept.length} (${chars(kept)} chars), letterless ${letterless.length}, ` +
      `copied ${copied.length}/${sent.size} (${chars(copied.map(([id]) => id))} chars): ${sample}`,
  );
}

/** Segments translated before the brief existed take its replacements for wrong renderings. */
async function fixWithBrief(
  brief: Brief | null,
  sent: Map<number, string>,
  sources: Map<number, string>,
  keys: Map<number, string>,
  settings: Settings,
  emit: Emit,
) {
  if (!brief?.fixes.length) return;
  let fixed = 0;
  for (const [id, text] of sent) {
    const next = polish(applyTerms(text, brief.fixes), settings.target.code);
    if (next === text || !isValidTranslation(sources.get(id) ?? "", next)) continue;
    fixed++;
    emit({ type: "segment", id, text: next, reviewed: false });
    store(keys.get(id)!, { t: next, r: "" });
  }
  console.info(`[borderless] brief fixed ${fixed} first-screen segments with ${brief.fixes.length} rules`);
}

/** Streams the model's reply to the page followed by one task. */
type Streamer = (task: string, what: string, firstAt: () => number | undefined, onRefusal: () => void, maxTokens: number) => AsyncGenerator<string>;

function claudeStreamer(page: PageDoc, settings: Settings, signal: AbortSignal): Streamer {
  const client = new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true });
  const base = {
    model: settings.translator,
    output_config: { effort: "low" as const },
    system: translatorPrompt(settings.target.name, settings.target.code),
    ...fallbackOptions(settings.translator),
  };
  const pageBlock = { type: "text" as const, text: pageText(page), cache_control: { type: "ephemeral" as const } };

  return async function* (task, what, firstAt, onRefusal, maxTokens) {
    const started = performance.now();
    const stream = client.beta.messages.stream(
      { ...base, max_tokens: maxTokens, messages: [{ role: "user", content: [pageBlock, { type: "text", text: task }] }] },
      { signal },
    );
    let finished = false;
    try {
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield event.delta.text;
      }
      finished = true;
    } finally {
      if (!finished) stream.abort();
    }
    const final = await stream.finalMessage();
    logUsage(what, started, final.usage, `, first ${Math.round(firstAt() ?? -1)}ms`);
    if (final.stop_reason === "refusal") onRefusal();
  };
}

interface DeepSeekChunk {
  choices?: { delta?: { content?: string } }[];
  usage?: { prompt_cache_hit_tokens?: number; prompt_cache_miss_tokens?: number; completion_tokens?: number };
}

function deepseekStreamer(page: PageDoc, settings: Settings, signal: AbortSignal): Streamer {
  const system = translatorPrompt(settings.target.name, settings.target.code);
  const pageBlock = pageText(page);
  return async function* (task, what, firstAt, _onRefusal, maxTokens) {
    const started = performance.now();
    const res = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      signal,
      headers: { "content-type": "application/json", authorization: `Bearer ${settings.deepseekKey}` },
      body: JSON.stringify({
        model: settings.translator,
        stream: true,
        stream_options: { include_usage: true },
        thinking: { type: "disabled" },
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: system },
          { role: "user", content: `${pageBlock}\n\n${task}` },
        ],
      }),
    });
    if (!res.ok || !res.body) throw new Error(`DeepSeek ${res.status}: ${(await res.text()).slice(0, 160)}`);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    let usage: DeepSeekChunk["usage"];
    let finished = false;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
          const chunk = JSON.parse(line.slice(6)) as DeepSeekChunk;
          if (chunk.usage) usage = chunk.usage;
          const text = chunk.choices?.[0]?.delta?.content;
          if (text) yield text;
        }
      }
      finished = true;
    } finally {
      if (!finished) void reader.cancel().catch(() => {});
    }
    console.info(
      `[borderless] ${what}: done ${Math.round(performance.now() - started)}ms, first ${Math.round(firstAt() ?? -1)}ms, ` +
        `in 0 cache-read ${usage?.prompt_cache_hit_tokens ?? 0} cache-write ${usage?.prompt_cache_miss_tokens ?? 0} out ${usage?.completion_tokens ?? 0}`,
    );
  };
}

export async function review(
  page: PageDoc,
  ids: number[],
  translations: Record<number, string>,
  settings: Settings,
  emit: Emit,
  signal: AbortSignal,
): Promise<void> {
  if (!reviews(settings) || !ids.length) return emit({ type: "done" });
  const client = new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true });
  const sources = new Map(page.segments.map((s) => [s.id, s.source]));
  const listed = Object.entries(translations).map(([id, t]) => `<t id="${id}">${t}</t>`).join("\n");
  const started = performance.now();
  const message = await client.beta.messages.create(
    {
      model: settings.reviewer,
      max_tokens: 16000,
      output_config: { effort: "low", format: { type: "json_schema", schema: REVIEW_SCHEMA } },
      system: reviewerPrompt(settings.target.name, settings.target.code),
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: pageText(page), cache_control: { type: "ephemeral" } },
            {
              type: "text",
              text: `<translations>\n${listed}\n</translations>\n\nSegments under review: ${ids.join(", ")}. The other translations are context; term rules may cover them too.`,
            },
          ],
        },
      ],
      ...fallbackOptions(settings.reviewer),
    },
    { signal },
  );
  if (message.stop_reason === "refusal") return emit({ type: "done" });
  const corrections = JSON.parse(message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("")) as Corrections;

  const underReview = new Set(ids);
  const editsById = new Map<number, Edit[]>();
  for (const e of corrections.edits) if (underReview.has(e.id)) editsById.set(e.id, [...(editsById.get(e.id) ?? []), e]);
  let changed = 0;
  for (const [key, before] of Object.entries(translations)) {
    const id = Number(key);
    const source = sources.get(id) ?? "";
    const after = polish(applyEdits(applyTerms(before, corrections.terms), editsById.get(id) ?? []), settings.target.code);
    const final = after !== before && isValidTranslation(source, after) ? after : before;
    if (final !== before) changed++;
    if (final !== before || underReview.has(id)) {
      emit({ type: "segment", id, text: final, reviewed: true });
      store(await cacheKey(settings, source), { t: final, r: settings.reviewer });
    }
  }
  logUsage(
    `review ${ids.length} segments`,
    started,
    message.usage,
    `, ${corrections.terms.length} terms, ${corrections.edits.length} edits, ${changed} changed`,
  );
  emit({ type: "done" });
}

export async function testKey(provider: Provider, apiKey: string): Promise<void> {
  if (provider === "claude") {
    await new Anthropic({ apiKey, dangerouslyAllowBrowser: true }).models.list({ limit: 1 });
    return;
  }
  const res = await fetch("https://api.deepseek.com/models", { headers: { authorization: `Bearer ${apiKey}` } });
  if (!res.ok) throw Object.assign(new Error(`DeepSeek ${res.status}`), { status: res.status });
}
