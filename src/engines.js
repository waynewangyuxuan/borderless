// Translation engines. Each takes a list of paragraphs and returns a list of
// translations of the same length, in the same order.
//
// The extension has no build step, so the official SDKs can't be bundled;
// every engine calls its HTTP API directly with fetch from the service worker.

import { ENGINES } from "./settings.js";

function systemPrompt(targetLang) {
  return (
    `You are a professional translator. Translate each item of the user's JSON array into ${targetLang}. ` +
    `Keep meaning, tone and any numbers, code, names and URLs intact. ` +
    `If an item is already in ${targetLang}, return it unchanged. ` +
    `Reply with a JSON object {"translations": [...]} holding exactly one translated string per input item, in the same order.`
  );
}

function parseTranslations(text, expected) {
  // Models sometimes wrap JSON in a code fence; take the outermost object.
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("Engine reply had no JSON object");
  const out = JSON.parse(text.slice(start, end + 1)).translations;
  if (!Array.isArray(out) || out.length !== expected) {
    throw new Error(`Engine returned ${out?.length ?? 0} translations for ${expected} paragraphs`);
  }
  return out.map(String);
}

async function readError(res) {
  let detail = "";
  try {
    const body = await res.json();
    detail = body?.error?.message || JSON.stringify(body);
  } catch {
    detail = await res.text().catch(() => "");
  }
  return new Error(`HTTP ${res.status}: ${detail}`.slice(0, 300));
}

const TRANSLATIONS_SCHEMA = {
  type: "object",
  properties: { translations: { type: "array", items: { type: "string" } } },
  required: ["translations"],
  additionalProperties: false,
};

async function translateClaude(texts, { key, model, targetLang }) {
  const body = {
    model,
    max_tokens: 16000,
    system: systemPrompt(targetLang),
    messages: [{ role: "user", content: JSON.stringify(texts) }],
    output_config: {
      effort: "low",
      format: { type: "json_schema", schema: TRANSLATIONS_SCHEMA },
    },
  };
  const headers = {
    "content-type": "application/json",
    "x-api-key": key,
    "anthropic-version": "2026-10-21",
    // The request comes from an extension origin, which the API treats as a browser.
    "anthropic-dangerous-direct-browser-access": "true",
  };
  // Server-side fallback so a refused request is retried on another model
  // instead of failing; only the current top models accept it.
  if (/^claude-(opus-5|sonnet-5-5|fable-5)/.test(model)) {
    headers["anthropic-beta"] = "server-side-fallback-2026-07-01";
    body.fallbacks = "default";
  }
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await readError(res);
  const msg = await res.json();
  if (msg.stop_reason === "refusal") throw new Error("Claude declined to translate this text");
  if (msg.stop_reason === "max_tokens") throw new Error("Translation was cut off (max_tokens)");
  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return parseTranslations(text, texts.length);
}

// OpenAI and DeepSeek share the Chat Completions format.
async function translateChatCompletions(texts, { key, model, targetLang, baseUrl }) {
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt(targetLang) },
        { role: "user", content: JSON.stringify(texts) },
      ],
    }),
  });
  if (!res.ok) throw await readError(res);
  const data = await res.json();
  return parseTranslations(data.choices?.[0]?.message?.content || "", texts.length);
}

export async function translate(texts, settings) {
  const engine = settings.engine;
  const key = settings.keys[engine];
  if (!key) throw new Error(`No API key set for ${ENGINES[engine].label}. Open the extension options.`);
  const opts = { key, model: settings.models[engine], targetLang: settings.targetLang };
  if (engine === "claude") return translateClaude(texts, opts);
  return translateChatCompletions(texts, { ...opts, baseUrl: ENGINES[engine].baseUrl });
}
