import { describe, expect, it } from "vitest";
import { isInLanguage } from "./lang";

describe("isInLanguage", () => {
  it("takes Chinese as Chinese", () => {
    expect(isInLanguage("知事的公邸将被废除", "zh-CN")).toBe(true);
  });
  it("never takes kanji-heavy Japanese as Chinese", () => {
    expect(isInLanguage("津軽地方で竜巻発生か 電柱折れる", "zh-CN")).toBe(false);
    expect(isInLanguage("知事の公邸 廃止の動きが広がる", "zh-CN")).toBe(false);
  });
  it("leaves kanji-only labels to the script ratio", () => {
    expect(isInLanguage("送料無料", "zh-CN")).toBe(true);
  });
  it("takes Japanese as Japanese", () => {
    expect(isInLanguage("電柱折れる", "ja")).toBe(true);
  });
});
