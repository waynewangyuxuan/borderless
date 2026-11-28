import { describe, expect, it } from "vitest";
import { rejoin } from "./render";

const node = (name: string) => ({ name }) as unknown as Node;

describe("rejoin", () => {
  const hidden = node("hidden label");
  const section = node("section label");
  const icon = node("icon");

  it("returns lent atoms to their places", () => {
    expect(rejoin([hidden, section, icon], [hidden, section], new Set([icon]))).toEqual([hidden, section, icon]);
  });

  it("keeps what the page removed out", () => {
    expect(rejoin([hidden, section, icon], [hidden], new Set([icon]))).toEqual([hidden, icon]);
  });

  it("keeps what the page added, where it added it", () => {
    const added = node("added");
    expect(rejoin([hidden, icon], [added, hidden], new Set([icon]))).toEqual([added, hidden, icon]);
  });
});
