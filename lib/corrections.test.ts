import { describe, expect, it } from "vitest";
import { applyEdits, applyTerms } from "./corrections";
import { polish } from "./typography";
import { parseBrief } from "./brief";

describe("applyTerms", () => {
  it("unifies variants outside tags only", () => {
    const text = "<g1>智能体</g1>和代理都是 agent";
    expect(applyTerms(text, [{ variants: ["智能体", "代理"], use: "agent" }])).toBe("<g1>agent</g1>和agent都是 agent");
  });
});

describe("applyEdits", () => {
  it("replaces the exact span and ignores edits whose span is absent", () => {
    const edits = [
      { id: 1, find: "回复能够明显改善", replace: "回复会明显变好" },
      { id: 1, find: "不存在", replace: "x" },
    ];
    expect(applyEdits("LLM 的回复能够明显改善。", edits)).toBe("LLM 的回复会明显变好。");
  });
});

describe("polish", () => {
  it("turns half-width punctuation next to Chinese into full width", () => {
    expect(polish("适用场景:当我们有明确的标准,并且有价值时.", "zh-CN")).toBe("适用场景：当我们有明确的标准，并且有价值时。");
  });

  it("spaces Chinese from Latin, digits and inline code, through tags", () => {
    expect(polish("Hugging Face Hub是LLM的家园,增长了16倍", "zh-CN")).toBe("Hugging Face Hub 是 LLM 的家园，增长了 16 倍");
    expect(polish("调用<x1/>函数,见<g1>文档</g1>和<g2>API</g2>", "zh-CN")).toBe("调用 <x1/> 函数，见<g1>文档</g1>和 <g2>API</g2>");
  });

  it("leaves English punctuation in English text alone", () => {
    expect(polish("Zhu, Y. (2025). Best Practices: a study.", "zh-CN")).toBe("Zhu, Y. (2025). Best Practices: a study.");
  });

  it("does nothing for other languages", () => {
    expect(polish("テスト,test", "ja")).toBe("テスト,test");
  });
});

describe("parseBrief", () => {
  it("reads wrong renderings from the term list only", () => {
    const brief = parseBrief(`Domain: An engineering post about agents.
Tendency: Keep jargon in English.
Terms:
- agent → agent (not: 智能体, 代理)
- workflow → 工作流
- tool → 工具 (not: 器)
- prompt -> prompt（not：提示词）
- tool → 工具 (not: tool, tools)
- evaluation / evals → evaluation / evals (not: 评估)`);
    expect(brief.fixes).toEqual([
      { variants: ["智能体", "代理"], use: "agent" },
      { variants: ["提示词"], use: "prompt" },
    ]);
    expect(brief.text.startsWith("Domain:")).toBe(true);
  });
});
