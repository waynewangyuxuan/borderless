// Bilingual page translation. Injected on demand by the background worker;
// the guard keeps a second injection from adding a second copy.
(() => {
  if (window.__mytranslator) return;

  const BLOCK_TAGS = "p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,dd,dt,figcaption,summary,caption";
  // Anything that, inside a candidate, means the candidate is a container rather than a paragraph.
  const NESTED_BLOCKS = `${BLOCK_TAGS},div,section,article,ul,ol,table,pre,form`;
  const SKIP =
    "script,style,noscript,pre,code,textarea,input,select,svg,math,canvas,iframe,kbd,samp," +
    "nav,button,[role=navigation],[role=button],[role=menu],[role=menubar],[role=tablist],[role=toolbar]," +
    "[contenteditable=''],[contenteditable='true'],[translate='no'],.notranslate,.mt-translation";
  // Only these may be translated when very short; short list items and cells are usually UI.
  const SHORT_OK = "p,h1,h2,h3,h4,h5,h6,figcaption,blockquote";
  const MARK = "data-mt";
  const BATCH_ITEMS = 20;
  const BATCH_CHARS = 4000;
  const MAX_CONCURRENT = 3;

  let active = false;
  let queue = [];
  let inFlight = 0;
  let flushTimer = null;
  let rescanTimer = null;
  let viewObserver = null;
  let domObserver = null;

  // Tests can replace this to run without the extension.
  const send =
    window.__mytranslatorSend ||
    ((texts) => chrome.runtime.sendMessage({ type: "translate", texts }));

  function textOf(el) {
    return el.innerText.replace(/\s+/g, " ").trim();
  }

  function worthTranslating(text) {
    if (text.length < 2 || !/\p{L}/u.test(text)) return false;
    // Skip text that is already mostly Chinese/Japanese/Korean characters.
    const letters = text.match(/\p{L}/gu) || [];
    const cjk = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || [];
    return cjk.length / letters.length < 0.5;
  }

  function isVisible(el) {
    return el.getClientRects().length > 0;
  }

  function findParagraphs(root) {
    const found = [];
    const candidates = root.querySelectorAll(`${BLOCK_TAGS},div,section,article`);
    for (const el of candidates) {
      if (el.hasAttribute(MARK) || el.closest(SKIP)) continue;
      if (el.querySelector(NESTED_BLOCKS)) continue; // container, not a paragraph
      if (!isVisible(el)) continue;
      const text = textOf(el);
      if (!worthTranslating(text)) continue;
      if (text.split(" ").length < 3 && !el.matches(SHORT_OK)) continue;
      found.push(el);
    }
    return found;
  }

  function scan() {
    for (const el of findParagraphs(document.body)) {
      el.setAttribute(MARK, "seen");
      viewObserver.observe(el);
    }
  }

  function addSlot(el) {
    const slot = document.createElement("font");
    slot.className = "mt-translation mt-loading";
    slot.textContent = "…";
    el.appendChild(slot);
    return slot;
  }

  function enqueue(el) {
    const text = textOf(el).slice(0, BATCH_CHARS);
    el.setAttribute(MARK, "queued");
    queue.push({ el, text, slot: addSlot(el) });
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 150);
  }

  function nextBatch() {
    const batch = [];
    let chars = 0;
    while (queue.length && batch.length < BATCH_ITEMS && chars + queue[0].text.length <= BATCH_CHARS) {
      const item = queue.shift();
      chars += item.text.length;
      batch.push(item);
    }
    if (!batch.length && queue.length) batch.push(queue.shift()); // one oversized paragraph
    return batch;
  }

  async function flush() {
    while (active && queue.length && inFlight < MAX_CONCURRENT) {
      const batch = nextBatch();
      inFlight++;
      runBatch(batch).finally(() => {
        inFlight--;
        flush();
      });
    }
  }

  async function runBatch(batch) {
    let reply;
    try {
      reply = await send(batch.map((b) => b.text));
    } catch (err) {
      reply = { error: String(err.message || err) };
    }
    batch.forEach((item, i) => {
      if (!item.slot.isConnected) return; // turned off meanwhile
      item.slot.classList.remove("mt-loading");
      if (reply?.error) {
        item.slot.classList.add("mt-error");
        item.slot.textContent = `⚠ ${reply.error}`;
      } else {
        item.slot.textContent = reply.translations[i];
      }
      item.el.setAttribute(MARK, "done");
    });
  }

  function start() {
    active = true;
    viewObserver = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          viewObserver.unobserve(e.target);
          enqueue(e.target);
        }
      },
      { rootMargin: "600px 0px" },
    );
    // Pick up content that appears later (infinite scroll, SPA navigation).
    domObserver = new MutationObserver(() => {
      clearTimeout(rescanTimer);
      rescanTimer = setTimeout(scan, 500);
    });
    domObserver.observe(document.body, { childList: true, subtree: true });
    scan();
  }

  function stop() {
    active = false;
    clearTimeout(flushTimer);
    clearTimeout(rescanTimer);
    viewObserver?.disconnect();
    domObserver?.disconnect();
    queue = [];
    document.querySelectorAll(".mt-translation").forEach((n) => n.remove());
    document.querySelectorAll(`[${MARK}]`).forEach((n) => n.removeAttribute(MARK));
  }

  function toggle() {
    active ? stop() : start();
    return active;
  }

  window.__mytranslator = { toggle, isActive: () => active };

  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === "toggle") sendResponse({ active: toggle() });
    });
  }
})();
