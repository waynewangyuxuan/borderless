window.__survey = (() => {
  const SKIP = "script,style,noscript,code,pre,kbd,samp,svg,math,textarea,input,select,[translate=no],.notranslate,mjx-container,.katex";
  const POOL = "的一是在不了有和人这中大为上个国我以要他时来用们生到作地于出就分对成会可主发年动同工也能下过子说产种面而方后多定行学法所民得经十三之进着等部度家电力里如水化高自二理起小物现实加量都两体制机当使点从业本去把性好应开它合还因由其些然前外天政四日那社义事平形相全表间样与关各重新线内数正心反你明看原又么利比或但质气第向道命此变条只没结解问意建月公无系军很情者最立代想已通并提直题党程展五果料象员革位入常文总次品式活设及管特件长求老头基资边流路级少图山统接知较将组见计别她手角期根论运农指几九区强放决西被干做必战先回则任取据处理府研质受";
  const KEEP = /[A-Z]{2,}|[a-z][A-Z]|[_.\d\/#@<>(){}\[\]=+-]/;

  function skipped(node) {
    return node.parentElement?.closest(SKIP);
  }

  function textNodes(root = document.body) {
    const out = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (!/\p{L}/u.test(n.nodeValue) || n.nodeValue.trim().length < 2) return NodeFilter.FILTER_REJECT;
        if (skipped(n)) return NodeFilter.FILTER_REJECT;
        const el = n.parentElement;
        if (!el || el.getClientRects().length === 0) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    while (walker.nextNode()) out.push(walker.currentNode);
    return out;
  }

  let seed = 7;
  function chineseOf(len) {
    let s = "";
    for (let i = 0; i < len; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      s += POOL[seed % POOL.length];
      if (i > 0 && i % 14 === 13 && i < len - 2) s += "，";
    }
    return s;
  }

  function pseudoTranslate(text) {
    const lead = text.match(/^\s*/)[0];
    const trail = text.match(/\s*$/)[0];
    const words = text.trim().split(/\s+/);
    const parts = [];
    let plain = 0;
    const flush = () => {
      if (plain) parts.push(chineseOf(Math.max(1, Math.round(plain * 0.33))));
      plain = 0;
    };
    for (const w of words) {
      if (KEEP.test(w.replace(/[.,;:!?)"']+$/, "").replace(/^[("']+/, ""))) {
        flush();
        parts.push(w);
      } else {
        plain += w.length + 1;
      }
    }
    flush();
    let out = parts.join(" ");
    if (/[.!?]$/.test(text.trim())) out += "。";
    return lead + out + trail;
  }

  function overflowing() {
    const list = [];
    for (const el of document.body.querySelectorAll("*")) {
      if (el.closest(SKIP)) continue;
      if (!el.firstChild || el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 2) continue;
      const cs = getComputedStyle(el);
      const clips = cs.overflowX === "hidden" || cs.overflowY === "hidden" || cs.textOverflow === "ellipsis" || cs.overflow === "clip";
      if (!clips || el.clientWidth === 0) continue;
      if (![...el.childNodes].some((c) => c.nodeType === 3 && c.nodeValue.trim())) continue;
      list.push(el);
    }
    return list;
  }

  function describe(el) {
    const r = el.getBoundingClientRect();
    return {
      tag: el.tagName.toLowerCase(),
      cls: (el.className && typeof el.className === "string" ? el.className : "").slice(0, 60),
      text: el.innerText.trim().slice(0, 60),
      w: Math.round(r.width),
      h: Math.round(r.height),
    };
  }

  function weighted(nodes, key) {
    const tally = new Map();
    for (const n of nodes) {
      const v = key(getComputedStyle(n.parentElement), n.parentElement);
      tally.set(v, (tally.get(v) || 0) + n.nodeValue.length);
    }
    const total = [...tally.values()].reduce((a, b) => a + b, 0) || 1;
    return [...tally.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([v, c]) => ({ v, share: +(c / total).toFixed(2) }));
  }

  function analyze() {
    const nodes = textNodes();
    const chars = nodes.reduce((a, n) => a + n.nodeValue.length, 0);
    const all = document.body.querySelectorAll("*");
    let shadow = 0, pseudo = 0, sticky = 0;
    const sample = all.length > 6000 ? [...all].filter((_, i) => i % Math.ceil(all.length / 6000) === 0) : all;
    for (const el of sample) {
      if (el.shadowRoot) shadow++;
      for (const p of ["::before", "::after"]) {
        const c = getComputedStyle(el, p).content;
        if (c && c !== "none" && c !== "normal" && /\p{L}{2,}/u.test(c.replace(/counter\([^)]*\)|attr\([^)]*\)/g, ""))) pseudo++;
      }
      const pos = getComputedStyle(el).position;
      if ((pos === "fixed" || pos === "sticky") && el.innerText?.trim()) sticky++;
    }
    const html = document.documentElement;
    const gen = document.querySelector('meta[name=generator]')?.content || "";
    const framework = [
      window.__NEXT_DATA__ || document.getElementById("__next") ? "next" : "",
      document.querySelector("[data-reactroot],#root") ? "react-root" : "",
      document.getElementById("___gatsby") ? "gatsby" : "",
      gen,
      document.querySelector(".theme-doc-markdown") ? "docusaurus" : "",
      document.querySelector("[data-v-app],#app[data-server-rendered]") ? "vue" : "",
    ].filter(Boolean);
    return {
      lang: html.lang,
      textNodes: nodes.length,
      chars,
      elements: all.length,
      fonts: weighted(nodes, (cs) => cs.fontFamily.split(",").slice(0, 2).join(",").trim()),
      letterSpacing: weighted(nodes, (cs) => cs.letterSpacing),
      lineHeightRatio: weighted(nodes, (cs) => {
        const lh = parseFloat(cs.lineHeight);
        return isNaN(lh) ? "normal" : (lh / parseFloat(cs.fontSize)).toFixed(2);
      }),
      italicShare: weighted(nodes, (cs) => cs.fontStyle).find((x) => x.v === "italic")?.share || 0,
      uppercaseShare: weighted(nodes, (cs) => cs.textTransform).find((x) => x.v === "uppercase")?.share || 0,
      nowrapClipped: [...all].filter((el) => {
        const cs = getComputedStyle(el);
        return cs.whiteSpace === "nowrap" && (cs.overflow === "hidden" || cs.textOverflow === "ellipsis");
      }).length,
      shadowRoots: shadow,
      iframes: document.querySelectorAll("iframe").length,
      pseudoTextElements: pseudo,
      stickyWithText: sticky,
      pre: document.querySelectorAll("pre").length,
      inlineCode: document.querySelectorAll(":not(pre) > code").length,
      math: document.querySelectorAll("math,mjx-container,.katex").length,
      tables: document.querySelectorAll("table").length,
      svgText: document.querySelectorAll("svg text").length,
      attrText: document.querySelectorAll("[title],[placeholder],[aria-label]").length,
      framework,
      docHeight: html.scrollHeight,
    };
  }

  function anchor() {
    const ps = [...document.querySelectorAll("main p, article p, p")].filter(
      (p) => p.innerText.trim().length > 200 && p.getClientRects().length && !p.closest("nav,footer,header"),
    );
    const p = ps[Math.min(2, ps.length - 1)];
    if (!p) return null;
    p.setAttribute("data-survey-anchor", "1");
    return true;
  }

  function anchorTop() {
    const p = document.querySelector("[data-survey-anchor]");
    return p ? Math.round(p.getBoundingClientRect().top) : null;
  }

  function replaceAll() {
    const before = new Set(overflowing());
    const nodes = textNodes();
    for (const n of nodes) n.nodeValue = pseudoTranslate(n.nodeValue);
    const after = overflowing().filter((el) => !before.has(el));
    return {
      replaced: nodes.length,
      newOverflow: after.length,
      newOverflowSample: after.slice(0, 8).map(describe),
      docHeightAfter: document.documentElement.scrollHeight,
    };
  }

  return { analyze, anchor, anchorTop, replaceAll };
})();
