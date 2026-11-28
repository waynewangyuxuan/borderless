// A page brief: the translator model reads the whole page once and writes how its
// terms are handled, so batches translated in parallel share one tendency.
import type { TermRule } from "./corrections";

export interface Brief {
  text: string;
  /** Wrong renderings the brief names, replaced in segments translated before it arrived. */
  fixes: TermRule[];
}

export function briefInstruction(lang: string): string {
  return `Before any translation, write a brief for the translators of this page. Write it in English, except renderings, which are in ${lang}. At most 250 words, in exactly this form:

Domain: one or two sentences: what this page is, who reads it, its register.
Tendency: two to four sentences on how this page's kinds of terms are handled in ${lang}, so a translator can decide terms the list does not cover. Keep a term as written only when practitioners writing in ${lang} commonly leave it untranslated; a noun with a natural, widely used ${lang} word is translated even when the page uses it technically.
Terms:
- source term → rendering
- source term → rendering (not: wrong rendering, wrong rendering)

List up to 25 terms that recur on the page or that a translator might render inconsistently. The rendering is the source term itself when it stays as written. Add "(not: …)" only for ${lang} renderings a translator is likely to produce instead, and only when each of them can mean nothing else on this page.
Reply with the brief only.`;
}

const TERM_LINE = /^\s*[-*•]\s*(.+?)\s*(?:→|->)\s*(.+?)\s*(?:[(（]\s*not\s*[:：]\s*([^)）]*)[)）])?\s*$/i;

export function parseBrief(text: string): Brief {
  const fixes: TermRule[] = [];
  const terms = text.split(/^\s*Terms\s*:/im)[1] ?? "";
  for (const line of terms.split("\n")) {
    const m = TERM_LINE.exec(line);
    if (!m?.[3]) continue;
    const use = m[2]!.trim();
    // Single characters are too ambiguous to replace page-wide.
    // Only target-script variants: a Latin variant would also match inside kept English text.
    const variants = m[3]
      .split(/[,，、;；]/)
      .map((v) => v.trim())
      .filter((v) => v.length >= 2 && /[^\x00-\x7f]/.test(v) && v !== use && !use.includes(v));
    // A rendering with alternatives ("evaluation / evals") is not one replacement.
    if (use && !/[/|]/.test(use) && variants.length) fixes.push({ variants, use });
  }
  return { text: text.trim(), fixes };
}
