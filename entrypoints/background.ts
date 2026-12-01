import type { Browser } from "wxt/browser";
import { captureCrop, readImage } from "@/lib/image";
import { TRANSLATE_PORT, type CaptureResult, type ImageResult, type PageStatus, type TabMessage, type TestKeyResult, type TranslateEvent, type WorkRequest, type WorkerMessage } from "@/lib/protocol";
import { loadSettings, missingKey } from "@/lib/settings";
import { review, testKey, translate } from "@/lib/translate";

const CONTENT = "/content-scripts/content.js";
const AUTO_ID = "always-translate";

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    if (reason === "install" && missingKey(await loadSettings())) await browser.runtime.openOptionsPage();
    await syncAutoSites();
  });
  browser.runtime.onStartup.addListener(() => void syncAutoSites());
  browser.permissions.onRemoved.addListener(() => void syncAutoSites());

  browser.commands.onCommand.addListener(async (command) => {
    if (command !== "toggle") return;
    const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab?.id !== undefined) await tabCall(tab.id, { type: "toggle" });
  });

  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== TRANSLATE_PORT) return;
    const abort = new AbortController();
    port.onDisconnect.addListener(() => abort.abort());
    port.onMessage.addListener(async (req: WorkRequest) => {
      const emit = (e: TranslateEvent) => {
        if (!abort.signal.aborted) port.postMessage(e);
      };
      try {
        const settings = await loadSettings();
        if (req.kind === "translate") await translate(req.page, req.ids, settings, emit, abort.signal, req.screen);
        else await review(req.page, req.ids, req.translations, settings, emit, abort.signal);
      } catch (err) {
        if (!abort.signal.aborted) emit({ type: "error", message: describe(err) });
      }
    });
  });

  browser.runtime.onMessage.addListener((msg: WorkerMessage, sender, respond) => {
    if (msg.type === "capture") {
      const windowId = sender.tab?.windowId;
      if (windowId === undefined) return;
      captureCrop(windowId, msg.crop, msg.ratio)
        .then((jpeg) => respond({ ok: true, jpeg } satisfies CaptureResult))
        .catch((err) => respond({ ok: false, message: describe(err) } satisfies CaptureResult));
      return true;
    }
    if (msg.type === "image") {
      loadSettings()
        .then((settings) => readImage(msg.src, msg.jpeg, settings))
        .then((blocks) => respond({ ok: true, blocks } satisfies ImageResult))
        .catch((err) => respond({ ok: false, message: describe(err) } satisfies ImageResult));
      return true;
    }
    if (msg.type === "test-key") {
      testKey(msg.provider, msg.apiKey)
        .then(() => respond({ ok: true } satisfies TestKeyResult))
        .catch((err) => respond({ ok: false, message: describe(err) } satisfies TestKeyResult));
      return true;
    }
    if (msg.type === "tab") {
      void tabCall(msg.tabId, msg.msg).then(respond);
      return true;
    }
    if (msg.type === "offer-auto") {
      // Chrome asks for a site permission only on a click in our own page, so the popup takes it from here.
      void browser.storage.session
        .set({ offer: msg.host })
        .then(() => browser.action.openPopup())
        .catch(() => undefined);
      return false;
    }
    if (msg.type === "auto-sites") {
      void syncAutoSites().then(() => respond(true));
      return true;
    }
  });

  // The local test harness drives tabs through the same path as the toolbar.
  (globalThis as { borderless?: unknown }).borderless = { tabCall, syncAutoSites };
});

/**
 * Sends a message to the page's translator, injecting it first when the page has none yet.
 * Injection works when the user just invoked the extension on this tab (activeTab) or the
 * site is granted; otherwise, and on pages no extension may touch, the answer is undefined.
 */
async function tabCall(tabId: number, msg: TabMessage): Promise<PageStatus | undefined> {
  const send = () => browser.tabs.sendMessage(tabId, msg) as Promise<PageStatus | undefined>;
  try {
    return await send();
  } catch {
    // No translator in this page yet.
  }
  if (msg.type === "status") {
    const tab = await browser.tabs.get(tabId).catch(() => undefined);
    return tab?.url && /^https?:/.test(tab.url) && !/chromewebstore\.google\.com|chrome\.google\.com\/webstore/.test(tab.url)
      ? { state: "off", done: 0, total: 0, images: { done: 0, total: 0 } }
      : undefined;
  }
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: [CONTENT] });
    return await send();
  } catch {
    return undefined;
  }
}

/** Always-translate sites the user granted get the translator registered on load. */
async function syncAutoSites() {
  const { autoSites } = await loadSettings();
  const granted = await Promise.all(
    autoSites.map(async (host) => ((await browser.permissions.contains({ origins: [originOf(host)] })) ? originOf(host) : null)),
  );
  const matches = granted.filter((m): m is string => Boolean(m));
  const existing = await browser.scripting.getRegisteredContentScripts({ ids: [AUTO_ID] });
  if (existing.length) await browser.scripting.unregisterContentScripts({ ids: [AUTO_ID] });
  if (!matches.length) return;
  const script: Browser.scripting.RegisteredContentScript = { id: AUTO_ID, matches, js: [CONTENT], runAt: "document_start", persistAcrossSessions: true };
  await browser.scripting.registerContentScripts([script]);
}

export function originOf(host: string): string {
  return `*://${host}/*`;
}

function describe(err: unknown): string {
  if (err && typeof err === "object" && "status" in err) {
    const status = (err as { status?: number }).status;
    if (status === 401) return "API key 无效";
    if (status === 404) return "找不到这个模型";
    if (status === 429) return "请求太频繁，稍后再试";
    if (status === 529 || status === 503) return "服务暂时过载，稍后再试";
  }
  return err instanceof Error ? err.message.slice(0, 160) : String(err);
}
