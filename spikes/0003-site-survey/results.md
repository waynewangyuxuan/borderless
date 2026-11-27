# Site survey results (bet 0003)

29 pages, 26 surveyed. Every visible text node was replaced in place with
pseudo-Chinese of realistic length (0.33x English characters, terms with caps,
digits or symbols kept). Measured with installed Chrome, 1280x900.
Not reached: stackoverflow (Cloudflare challenge in headless; a real user's browser passes),
claude-blog and medium (wrong URLs, 404).

## Ranked challenges

1. Reading position jumps. 22 of 26 pages moved the paragraph being read
   upward after replacement: median ~55px, github 451px, anthropic 126px,
   react 122px. Chinese is shorter, content above shrinks, and browser scroll
   anchoring does not compensate for text-node edits. Must pin the reading
   anchor ourselves around every DOM write.
2. Serif pages get sans Chinese. anthropic (anthropicSerif), fowler (Lora),
   hf-blog (Charter), substack (Spectral): Chinese falls back to PingFang, so
   headings look heavy and body loses the page's voice. Needs a CJK fallback
   matched to the page's generic family (serif -> Songti SC / Noto Serif SC).
3. Text the walker never sees. Shadow DOM (github 37 roots, mdn 31),
   ::before/::after labels (apple 21, mdn 15, rust 15, lilianweng 13, github 12),
   and attributes (placeholder, title, aria-label: 40-1460 per page) stay English.
   Open shadow roots are reachable; pseudo content and attributes need separate passes.
4. Proper nouns. Author names, product and site names ("Hugging Face",
   "Google Brain") were translated by the mock; the real prompt must keep names,
   brands and identifiers. Model names with digits/caps were already safe.
5. Inline structure. Text-node replacement kept links, bold, inline code and
   code blocks intact on every page, but a sentence split across several
   inline elements gets translated as fragments. Translation needs the whole
   paragraph with inline markers, then mapped back to the nodes.
6. Italic Chinese (1-5% of text on most pages) renders as slanted CJK; restyle emphasis.
7. Letter-spacing set for Latin: apple-docs 99% of text, github-docs 44%,
   medium 13%. Not visibly bad at the sizes seen; reset only on headings with negative tracking.
8. Lazy and dynamic content: wikipedia grew 1710px on scroll, vercel 236px; react,
   next, stripe are SPAs. Needs a mutation observer and route-change handling.
9. Math: arxiv 142 and wikipedia 258 math nodes; left untouched by skipping
   math/mjx/katex, which looked right.

## Not a problem for Chinese

- Overflow: no new clipped or overflowing element on any page. Chinese is
  narrower than English, so fixed-size UI fits. It matters for longer target
  languages (frontend-ui-fit idea), not for the first build.
- Code blocks and inline code: skipped cleanly everywhere.
- Line height: pages use 1.4-1.8; Chinese read fine at those values.
