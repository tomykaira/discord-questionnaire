import { describe, expect, it } from "vitest";
import { parseVoteCustomId, renderPoll, voteCustomId } from "../src/render";

const base = {
  id: "abc123",
  question: "好きな果物は？",
  choices: [
    { label: "りんご", votes: 3 },
    { label: "みかん", votes: 1 },
  ],
  closesAt: 1_800_000_000_000,
};

describe("renderPoll", () => {
  it("受付中は得票と選択肢ごとのボタンを出す", () => {
    const { content, components } = renderPoll({ ...base, closed: false });
    expect(content).toContain("`████████░░` 75%（3票）");
    expect(content).toContain("`███░░░░░░░` 25%（1票）");
    expect(content).toContain("合計 4 票");
    expect(content).toContain("<t:1800000000:R>");
    const buttons = (components[0] as { components: { custom_id: string; label: string }[] }).components;
    expect(buttons.map((b) => b.label)).toEqual(["りんご", "みかん"]);
    expect(buttons[1]!.custom_id).toBe("qa:vote:abc123:1");
  });

  it("締切後はボタンを外し、最多得票に印を付ける", () => {
    const { content, components } = renderPoll({ ...base, closed: true });
    expect(components).toEqual([]);
    expect(content).toContain("🏆 **りんご**");
    expect(content).not.toContain("🏆 **みかん**");
    expect(content).toContain("締め切りました");
  });

  it("票がなければ 0% で印も付けない", () => {
    const { content } = renderPoll({
      ...base,
      choices: base.choices.map((c) => ({ ...c, votes: 0 })),
      closed: true,
    });
    expect(content).toContain("`░░░░░░░░░░` 0%（0票）");
    expect(content).not.toContain("🏆");
  });
});

describe("vote custom_id", () => {
  it("往復できる", () => {
    expect(parseVoteCustomId(voteCustomId("aB3", 2))).toEqual({ pollId: "aB3", idx: 2 });
  });

  it("不正な形式は null", () => {
    expect(parseVoteCustomId("qa:vote:../x:1")).toBeNull();
    expect(parseVoteCustomId("bingo:replace")).toBeNull();
  });
});
