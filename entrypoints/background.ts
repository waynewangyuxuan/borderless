import { TRANSLATE_PORT, type TestKeyResult, type TranslateEvent, type TranslateRequest, type WorkerMessage } from "@/lib/protocol";
import { loadSettings } from "@/lib/settings";
import { testKey, translate } from "@/lib/translate";

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    if (reason === "install" && !(await loadSettings()).apiKey) await browser.runtime.openOptionsPage();
  });

  browser.commands.onCommand.addListener(async (command) => {
    if (command !== "toggle") return;
    const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab?.id !== undefined) await browser.tabs.sendMessage(tab.id, { type: "toggle" }).catch(() => {});
  });

  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== TRANSLATE_PORT) return;
    const abort = new AbortController();
    port.onDisconnect.addListener(() => abort.abort());
    port.onMessage.addListener(async (req: TranslateRequest) => {
      const emit = (e: TranslateEvent) => {
        if (!abort.signal.aborted) port.postMessage(e);
      };
      try {
        await translate(req, await loadSettings(), emit, abort.signal);
      } catch (err) {
        if (!abort.signal.aborted) emit({ type: "error", message: describe(err) });
      }
    });
  });

  browser.runtime.onMessage.addListener((msg: WorkerMessage, _sender, respond) => {
    if (msg.type !== "test-key") return;
    testKey(msg.apiKey, msg.model)
      .then(() => respond({ ok: true } satisfies TestKeyResult))
      .catch((err) => respond({ ok: false, message: describe(err) } satisfies TestKeyResult));
    return true;
  });
});

function describe(err: unknown): string {
  if (err && typeof err === "object" && "status" in err) {
    const status = (err as { status?: number }).status;
    if (status === 401) return "API key 无效";
    if (status === 404) return "找不到这个模型";
    if (status === 429) return "请求太频繁，稍后再试";
    if (status === 529 || status === 503) return "Claude 暂时过载，稍后再试";
  }
  return err instanceof Error ? err.message.slice(0, 160) : String(err);
}
