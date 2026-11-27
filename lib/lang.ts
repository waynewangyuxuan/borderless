const SCRIPTS: Record<string, RegExp> = {
  "zh-CN": /\p{Script=Han}/u,
  "zh-TW": /\p{Script=Han}/u,
  ja: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
  ko: /\p{Script=Hangul}/u,
  en: /\p{Script=Latin}/u,
};

export function isInLanguage(text: string, code: string): boolean {
  const script = SCRIPTS[code];
  if (!script) return false;
  const letters = [...text].filter((c) => /\p{L}/u.test(c));
  if (!letters.length) return true;
  return letters.filter((c) => script.test(c)).length / letters.length > 0.5;
}
