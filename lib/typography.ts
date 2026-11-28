// Deterministic Chinese typography fixes applied to every translation:
// full-width punctuation next to Chinese text, and a space between Chinese and
// Latin letters, digits or inline code. Inline tags are treated as transparent.

const HAN = "\\p{Script=Han}";
const TAGS = "(?:<\\/?g\\d+>)*";
const LATIN = "[A-Za-z0-9]";
const ATOM = "<x\\d+\\/>";

const FULL_WIDTH: Record<string, string> = { ",": "，", ":": "：", ";": "；", "?": "？", "!": "！", "(": "（", ")": "）" };

const SPACING: [RegExp, string][] = [
  [new RegExp(`(${HAN})(${TAGS})(${LATIN}|${ATOM})`, "gu"), "$1 $2$3"],
  [new RegExp(`(${LATIN}|${ATOM}|%)(${TAGS})(${HAN})`, "gu"), "$1$2 $3"],
];

export function polish(text: string, lang: string): string {
  if (lang !== "zh-CN" && lang !== "zh-TW") return text;
  let out = text
    .replace(new RegExp(`(${HAN})${TAGS.replace("*", "*?")}\\s*([,:;?!])`, "gu"), (m, _h, p: string) => m.slice(0, -1).trimEnd() + FULL_WIDTH[p])
    .replace(new RegExp(`([,:;?!])\\s*(${HAN})`, "gu"), (_m, p: string, h: string) => FULL_WIDTH[p] + h)
    .replace(new RegExp(`(${HAN})\\.(?=\\s|$|${HAN}|<)`, "gu"), "$1。")
    .replace(new RegExp(`\\((?=[^()]*${HAN})([^()]*)\\)`, "gu"), "（$1）");
  for (const [re, to] of SPACING) out = out.replace(re, to);
  return out.replace(/([，。：；？！（）])\s+/g, "$1").replace(/\s+([，。：；？！）])/g, "$1");
}
