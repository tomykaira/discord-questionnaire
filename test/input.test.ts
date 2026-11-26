import { describe, expect, it } from "vitest";
import { DEFAULT_DURATION_MINUTES, normalizeDuration, parsePollInput } from "../src/input";

describe("parsePollInput", () => {
  it("前後の空白を除去し、空欄の選択肢を詰める", () => {
    expect(parsePollInput("  好きな果物は？ ", [" りんご ", "", "みかん", undefined])).toEqual({
      ok: true,
      question: "好きな果物は？",
      choices: ["りんご", "みかん"],
    });
  });

  it("選択肢は1つでもよい", () => {
    expect(parsePollInput("Q", ["A", "  ", "", ""])).toEqual({ ok: true, question: "Q", choices: ["A"] });
  });

  it("選択肢がなければエラー", () => {
    expect(parsePollInput("Q", ["  ", "", "", ""]).ok).toBe(false);
  });

  it("選択肢が5つ以上ならエラー", () => {
    expect(parsePollInput("Q", ["A", "B", "C", "D", "E"]).ok).toBe(false);
  });

  it("重複する選択肢はエラー", () => {
    expect(parsePollInput("Q", ["A", " A", "B"]).ok).toBe(false);
  });

  it("質問が空ならエラー", () => {
    expect(parsePollInput("   ", ["A", "B"]).ok).toBe(false);
  });
});

describe("normalizeDuration", () => {
  it("未指定・不正値は既定値", () => {
    expect(normalizeDuration(undefined)).toBe(DEFAULT_DURATION_MINUTES);
    expect(normalizeDuration(Number.NaN)).toBe(DEFAULT_DURATION_MINUTES);
    expect(normalizeDuration(0)).toBe(DEFAULT_DURATION_MINUTES);
    expect(normalizeDuration(99999)).toBe(DEFAULT_DURATION_MINUTES);
  });

  it("範囲内の整数はそのまま", () => {
    expect(normalizeDuration(60)).toBe(60);
  });
});
