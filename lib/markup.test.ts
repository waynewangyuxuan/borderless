import { describe, expect, it } from "vitest";
import { MarkupError, parseMarkup, stripMarkup } from "./markup";
import { SegmentStream } from "./stream";

describe("parseMarkup", () => {
  it("rebuilds nested wrappers and atoms in the translated order", () => {
    const out = parseMarkup("用 <x1/> 调用 <g2>缓存 <g1>API</g1></g2>。", { g: 2, x: 1 });
    expect(out).toEqual([
      "用 ",
      { kind: "x", n: 1 },
      " 调用 ",
      { kind: "g", n: 2, children: ["缓存 ", { kind: "g", n: 1, children: ["API"] }] },
      "。",
    ]);
  });

  it.each([
    ["missing tag", "只有 <g1>一个</g1>", { g: 2, x: 0 }],
    ["duplicate tag", "<x1/><x1/>", { g: 0, x: 1 }],
    ["unknown tag", "<g3>多</g3>", { g: 1, x: 0 }],
    ["crossed tags", "<g1><g2>交</g1></g2>", { g: 2, x: 0 }],
    ["unclosed tag", "<g1>开", { g: 1, x: 0 }],
  ])("rejects a %s", (_, text, counts) => {
    expect(() => parseMarkup(text, counts)).toThrow(MarkupError);
  });

  it("strips tags for plain text", () => {
    expect(stripMarkup("a <g1>b</g1> <x1/>c")).toBe("a b c");
  });
});

describe("SegmentStream", () => {
  it("emits each segment once its closing tag arrives, across chunk boundaries", () => {
    const s = new SegmentStream();
    expect(s.push('<t id="3">你')).toEqual([]);
    expect(s.push('好</t>\n<t id="4">世')).toEqual([{ id: 3, text: "你好" }]);
    expect(s.push("界</t>")).toEqual([{ id: 4, text: "世界" }]);
  });

  it("expands keep ranges in reply order", () => {
    const s = new SegmentStream();
    expect(s.push('<keep ids="7-9, 12"/>\n<t id="13">好</t><keep ids="2')).toEqual([
      { id: 7, text: null },
      { id: 8, text: null },
      { id: 9, text: null },
      { id: 12, text: null },
      { id: 13, text: "好" },
    ]);
    expect(s.push('0"/>')).toEqual([{ id: 20, text: null }]);
  });
});

describe("isValidTranslation", () => {
  it("accepts a translation with the same tags and rejects a lost link", async () => {
    const { isValidTranslation } = await import("./markup");
    const source = "See <g1>the docs</g1> and <x1/>.";
    expect(isValidTranslation(source, "参见<g1>文档</g1>和 <x1/>。")).toBe(true);
    expect(isValidTranslation(source, "参见文档和 <x1/>。")).toBe(false);
  });
});
