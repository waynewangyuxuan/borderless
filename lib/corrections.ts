// Corrections a reviewing model returns, applied by code. The reviewer never
// retranslates; it points at exact strings.

export interface TermRule {
  variants: string[];
  use: string;
}

export interface Edit {
  id: number;
  find: string;
  replace: string;
}

export interface Corrections {
  terms: TermRule[];
  edits: Edit[];
}

const TAG = /(<\/?g\d+>|<x\d+\/>)/;

export function applyTerms(text: string, terms: TermRule[]): string {
  if (!terms.length) return text;
  return text
    .split(TAG)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      for (const { variants, use } of terms) {
        for (const v of variants) if (v && v !== use) part = part.split(v).join(use);
      }
      return part;
    })
    .join("");
}

export function applyEdits(text: string, edits: Edit[]): string {
  for (const { find, replace } of edits) {
    if (find && text.includes(find)) text = text.replace(find, replace);
  }
  return text;
}
