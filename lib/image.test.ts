import { describe, expect, it } from "vitest";
import { parseBlocks } from "./image";

describe("parseBlocks", () => {
  it("reads blocks from a JSON reply wrapped in prose", () => {
    const reply = 'Here you go:\n{"blocks":[{"source":"たんぱく質 25g","text":"Protein 25 g"},{"source":"※","text":"  "}]}';
    expect(parseBlocks(reply)).toEqual([{ source: "たんぱく質 25g", text: "Protein 25 g" }]);
  });

  it("drops entries that are not source and text strings", () => {
    expect(parseBlocks('{"blocks":[{"source":1,"text":"x"},{"text":"y"},{"source":"a","text":"b"}]}')).toEqual([{ source: "a", text: "b" }]);
  });

  it("rejects a reply without blocks", () => {
    expect(() => parseBlocks('{"items":[]}')).toThrow();
  });
});
