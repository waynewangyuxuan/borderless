const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** The script a language is written in, and any script that rules it out: Chinese never has kana. */
const SCRIPTS: Record<string, { script: RegExp; never?: RegExp }> = {
  "zh-CN": { script: /\p{Script=Han}/u, never: KANA },
  "zh-TW": { script: /\p{Script=Han}/u, never: KANA },
  ja: { script: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u },
  ko: { script: /\p{Script=Hangul}/u },
  en: { script: /\p{Script=Latin}/u },
};

export function isInLanguage(text: string, code: string): boolean {
  const lang = SCRIPTS[code];
  if (!lang) return false;
  const letters = [...text].filter((c) => /\p{L}/u.test(c));
  if (!letters.length) return true;
  if (lang.never && letters.some((c) => lang.never!.test(c))) return false;
  return letters.filter((c) => lang.script.test(c)).length / letters.length > 0.5;
}
