export interface PollView {
  id: string;
  question: string;
  choices: { label: string; votes: number }[];
  closesAt: number;
  closed: boolean;
}

export const VOTE_PREFIX = "qa:vote:";
const BAR_WIDTH = 10;

export function voteCustomId(pollId: string, idx: number): string {
  return `${VOTE_PREFIX}${pollId}:${idx}`;
}

export function parseVoteCustomId(customId: string): { pollId: string; idx: number } | null {
  const m = /^qa:vote:([A-Za-z0-9]+):(\d)$/.exec(customId);
  return m ? { pollId: m[1]!, idx: Number(m[2]) } : null;
}

/** アンケートのメッセージ本文とボタンを作る。締切後はボタンを外す。 */
export function renderPoll(poll: PollView): { content: string; components: unknown[] } {
  const total = poll.choices.reduce((sum, c) => sum + c.votes, 0);
  const top = Math.max(...poll.choices.map((c) => c.votes));

  const lines = [`📊 **${escapeMarkdown(poll.question)}**`, ""];
  for (const c of poll.choices) {
    const ratio = total > 0 ? c.votes / total : 0;
    const filled = Math.round(ratio * BAR_WIDTH);
    const winner = poll.closed && total > 0 && c.votes === top;
    lines.push(`${winner ? "🏆 " : ""}**${escapeMarkdown(c.label)}**`);
    lines.push(
      `\`${"█".repeat(filled)}${"░".repeat(BAR_WIDTH - filled)}\` ${Math.round(ratio * 100)}%（${c.votes}票）`,
    );
  }
  lines.push("");
  const closesAt = Math.floor(poll.closesAt / 1000);
  lines.push(
    poll.closed
      ? `🔒 締め切りました · 合計 ${total} 票`
      : `🗳️ 合計 ${total} 票 · 締切 <t:${closesAt}:f>（<t:${closesAt}:R>）`,
  );

  const components = poll.closed
    ? []
    : [
        {
          type: 1,
          components: poll.choices.map((c, i) => ({
            type: 2,
            style: 2, // Secondary
            custom_id: voteCustomId(poll.id, i),
            label: c.label,
          })),
        },
      ];
  return { content: lines.join("\n"), components };
}

export function escapeMarkdown(s: string): string {
  return s.replace(/([\\*_~`|>])/g, "\\$1");
}
