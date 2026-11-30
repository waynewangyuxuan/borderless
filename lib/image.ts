import Anthropic from "@anthropic-ai/sdk";
import type { Crop, ImageText } from "./protocol";
import { providerOf, type Settings } from "./settings";

// Chrome allows two captures of the visible tab per second.
const CAPTURE_GAP_MS = 550;
const MAX_EDGE = 1400;

let lastCapture = 0;
let captures = Promise.resolve();

/** The visible part of the tab inside `crop`, as base64 JPEG. */
export function captureCrop(windowId: number, crop: Crop, ratio: number): Promise<string> {
  const run = captures.then(async () => {
    const wait = lastCapture + CAPTURE_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCapture = Date.now();
    const shot = await browser.tabs.captureVisibleTab(windowId, { format: "png" });
    return cropJpeg(shot, crop, ratio);
  });
  captures = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function cropJpeg(dataUrl: string, crop: Crop, ratio: number): Promise<string> {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const sx = Math.max(0, Math.round(crop.x * ratio));
  const sy = Math.max(0, Math.round(crop.y * ratio));
  const sw = Math.min(bitmap.width - sx, Math.round(crop.width * ratio));
  const sh = Math.min(bitmap.height - sy, Math.round(crop.height * ratio));
  const scale = Math.min(1, MAX_EDGE / Math.max(sw, sh));
  const canvas = new OffscreenCanvas(Math.round(sw * scale), Math.round(sh * scale));
  canvas.getContext("2d")!.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function prompt(lang: string): string {
  return `This image is part of a web page the reader is viewing. Find all text in it that is not in ${lang}. Group text that belongs together (a heading, a sentence, a label with its value, a table row) into blocks, in reading order.
For each block give the original text and a ${lang} translation the reader can rely on to make decisions. Keep numbers, units, sizes, model numbers and brand names exactly. Write [?] for any part you cannot read instead of guessing. Skip logos and decorative lettering that carry no information.
Answer with JSON only: {"blocks":[{"source":"...","text":"..."}]}, or {"blocks":[]} when there is no such text.`;
}

/** Text in the image, translated into the target language; cached by image address. */
export async function readImage(src: string, jpeg: string, settings: Settings): Promise<ImageText[]> {
  const key = await cacheKey(settings, src);
  const cached = (await browser.storage.local.get(key))[key] as ImageText[] | undefined;
  if (cached) return cached;
  const started = performance.now();
  const reply = providerOf(settings.translator) === "deepseek" ? await askDeepSeek(jpeg, settings) : await askClaude(jpeg, settings);
  const blocks = parseBlocks(reply);
  console.info(`[borderless] image: ${blocks.length} blocks, ${Math.round(performance.now() - started)}ms`);
  void browser.storage.local.set({ [key]: blocks });
  return blocks;
}

export function parseBlocks(reply: string): ImageText[] {
  const json = reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1);
  const parsed: unknown = JSON.parse(json);
  const blocks = (parsed as { blocks?: unknown }).blocks;
  if (!Array.isArray(blocks)) throw new Error("image reply has no blocks");
  return blocks
    .filter((b): b is ImageText => typeof b?.source === "string" && typeof b?.text === "string")
    .map((b) => ({ source: b.source.trim(), text: b.text.trim() }))
    .filter((b) => b.text);
}

async function askDeepSeek(jpeg: string, settings: Settings): Promise<string> {
  const res = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${settings.deepseekKey}` },
    body: JSON.stringify({
      model: settings.translator,
      thinking: { type: "disabled" },
      response_format: { type: "json_object" },
      max_tokens: 4000,
      messages: [
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpeg}` } },
            { type: "text", text: prompt(settings.target.name) },
          ],
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`DeepSeek ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return body.choices?.[0]?.message?.content ?? "";
}

async function askClaude(jpeg: string, settings: Settings): Promise<string> {
  const client = new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true });
  const message = await client.messages.create({
    model: settings.translator,
    max_tokens: 4000,
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpeg } },
          { type: "text", text: prompt(settings.target.name) },
        ],
      },
    ],
  });
  return message.content.map((c) => (c.type === "text" ? c.text : "")).join("");
}

async function cacheKey(settings: Settings, src: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${settings.translator}\n${settings.target.code}\n${src}`));
  return "i:" + [...new Uint8Array(digest).slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
