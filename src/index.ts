import { MAX_CHOICES, MAX_CHOICE_LENGTH, MIN_CHOICES, MAX_QUESTION_LENGTH, normalizeDuration, parsePollInput } from "./input";
import { castVote, closePoll, createPoll, getPoll, hashVoter, type StoredPoll } from "./poll";
import { escapeMarkdown, parseVoteCustomId, renderPoll } from "./render";
import { verifyDiscordRequest } from "./verify";

// https://discord.com/developers/docs/interactions/receiving-and-responding
const InteractionType = { PING: 1, APPLICATION_COMMAND: 2, MESSAGE_COMPONENT: 3, MODAL_SUBMIT: 5 } as const;
const ResponseType = { PONG: 1, CHANNEL_MESSAGE: 4, UPDATE_MESSAGE: 7, MODAL: 9 } as const;
const EPHEMERAL = 1 << 6;

const COMMAND_NAME = "question_anon";
const MODAL_PREFIX = "qa:create:";
const INPUT = { question: "question", choices: ["choice1", "choice2", "choice3", "choice4"] } as const;

interface Interaction {
  type: number;
  application_id: string;
  token: string;
  guild_id?: string;
  channel_id?: string;
  channel?: { id: string };
  member?: { user: { id: string } };
  user?: { id: string };
  data?: {
    name?: string;
    options?: { name: string; value?: unknown }[];
    custom_id?: string;
    components?: ModalComponent[];
  };
}

interface ModalComponent {
  custom_id?: string;
  value?: string;
  components?: ModalComponent[];
  component?: ModalComponent;
}

type InteractionResponse = { type: number; data?: Record<string, unknown> };

export default {
  async fetch(request, env, ctx): Promise<Response> {
    if (request.method !== "POST") return new Response("Not Found", { status: 404 });

    const body = await request.text();
    const valid = await verifyDiscordRequest(
      request.headers.get("X-Signature-Ed25519"),
      request.headers.get("X-Signature-Timestamp"),
      body,
      env.DISCORD_PUBLIC_KEY,
    );
    if (!valid) return new Response("Bad request signature", { status: 401 });

    const interaction = JSON.parse(body) as Interaction;
    try {
      return Response.json(await handleInteraction(interaction, env, ctx));
    } catch (e) {
      console.error(e);
      return Response.json(ephemeral("エラーが発生しました。しばらくしてからもう一度お試しください。"));
    }
  },
} satisfies ExportedHandler<Env>;

async function handleInteraction(
  interaction: Interaction,
  env: Env,
  ctx: ExecutionContext,
): Promise<InteractionResponse> {
  if (interaction.type === InteractionType.PING) return { type: ResponseType.PONG };

  const guildId = interaction.guild_id;
  const channelId = interaction.channel?.id ?? interaction.channel_id;
  const userId = interaction.member?.user.id ?? interaction.user?.id;
  if (!guildId || !channelId || !userId) return ephemeral("このコマンドはサーバー内でのみ使えます。");

  switch (interaction.type) {
    case InteractionType.APPLICATION_COMMAND: {
      if (interaction.data?.name !== COMMAND_NAME) break;
      const duration = interaction.data.options?.find((o) => o.name === "duration")?.value;
      return createModal(normalizeDuration(duration));
    }
    case InteractionType.MODAL_SUBMIT: {
      const customId = interaction.data?.custom_id ?? "";
      if (!customId.startsWith(MODAL_PREFIX)) break;
      const minutes = normalizeDuration(Number(customId.slice(MODAL_PREFIX.length)));
      const components = interaction.data?.components ?? [];
      return handleCreateSubmit(env.DB, {
        guildId,
        channelId,
        userId,
        minutes,
        question: findInputValue(components, INPUT.question) ?? "",
        choices: INPUT.choices.map((id) => findInputValue(components, id)),
      });
    }
    case InteractionType.MESSAGE_COMPONENT: {
      const vote = parseVoteCustomId(interaction.data?.custom_id ?? "");
      if (!vote) break;
      return handleVote(env, ctx, interaction, userId, vote.pollId, vote.idx);
    }
  }
  return ephemeral("不明な操作です。");
}

function createModal(minutes: number): InteractionResponse {
  const textInput = (customId: string, label: string, opts: Record<string, unknown>) => ({
    type: 1,
    components: [{ type: 4, custom_id: customId, label, ...opts }],
  });
  return {
    type: ResponseType.MODAL,
    data: {
      custom_id: `${MODAL_PREFIX}${minutes}`,
      title: `匿名アンケートを作成（${formatDuration(minutes)}）`,
      components: [
        textInput(INPUT.question, "質問", {
          style: 2, // Paragraph
          placeholder: "質問を入力",
          required: true,
          max_length: MAX_QUESTION_LENGTH,
        }),
        ...INPUT.choices.slice(0, MAX_CHOICES).map((id, i) =>
          textInput(id, `選択肢 ${i + 1}${i >= MIN_CHOICES ? "（任意）" : ""}`, {
            style: 1, // Short
            required: i < MIN_CHOICES,
            max_length: MAX_CHOICE_LENGTH,
          }),
        ),
      ],
    },
  };
}

async function handleCreateSubmit(
  db: D1Database,
  input: {
    guildId: string;
    channelId: string;
    userId: string;
    minutes: number;
    question: string;
    choices: (string | undefined)[];
  },
): Promise<InteractionResponse> {
  const parsed = parsePollInput(input.question, input.choices);
  if (!parsed.ok) {
    return ephemeral(`${parsed.error}\nもう一度 \`/${COMMAND_NAME}\` を実行してください。`);
  }

  const now = Date.now();
  const closesAt = now + input.minutes * 60_000;
  const id = await createPoll(
    db,
    {
      guildId: input.guildId,
      channelId: input.channelId,
      createdBy: input.userId,
      question: parsed.question,
      choices: parsed.choices,
      closesAt,
    },
    now,
  );
  const view = renderPoll({
    id,
    question: parsed.question,
    choices: parsed.choices.map((label) => ({ label, votes: 0 })),
    closesAt,
    closed: false,
  });
  return { type: ResponseType.CHANNEL_MESSAGE, data: { ...view, allowed_mentions: { parse: [] } } };
}

async function handleVote(
  env: Env,
  ctx: ExecutionContext,
  interaction: Interaction,
  userId: string,
  pollId: string,
  idx: number,
): Promise<InteractionResponse> {
  const now = Date.now();
  const poll = await getPoll(env.DB, pollId);
  if (!poll) return ephemeral("このアンケートは見つかりませんでした。");
  const label = poll.choices[idx]?.label;
  if (label === undefined) return ephemeral("不明な選択肢です。");

  if (!poll.closed && now >= poll.closesAt) {
    // 締切時刻を過ぎて最初に操作されたときに確定し、メッセージを結果表示に切り替える
    await closePoll(env.DB, pollId, now);
    poll.closed = true;
  }
  if (poll.closed) return updateWithNotice(ctx, interaction, poll, "このアンケートは締め切られています。");

  const voterHash = await hashVoter(env.VOTER_HASH_KEY, pollId, userId);
  const result = await castVote(env.DB, pollId, voterHash, idx, now);
  switch (result) {
    case "duplicate":
      return ephemeral("このアンケートにはすでに投票済みです。");
    case "closed": {
      await closePoll(env.DB, pollId, now);
      const latest = await getPoll(env.DB, pollId);
      return updateWithNotice(ctx, interaction, latest ?? { ...poll, closed: true }, "このアンケートは締め切られています。");
    }
    case "voted": {
      const latest = (await getPoll(env.DB, pollId)) ?? poll;
      return updateWithNotice(
        ctx,
        interaction,
        latest,
        `「${escapeMarkdown(label)}」に投票しました。`,
      );
    }
  }
}

/**
 * アンケートのメッセージを最新の集計で書き換え、操作した本人にだけ通知を送る。
 * 1つの Interaction への応答は1つなので、通知は応答後のフォローアップで送る。
 */
function updateWithNotice(
  ctx: ExecutionContext,
  interaction: Interaction,
  poll: StoredPoll,
  notice: string,
): InteractionResponse {
  ctx.waitUntil(sendEphemeralFollowup(interaction.application_id, interaction.token, notice));
  return {
    type: ResponseType.UPDATE_MESSAGE,
    data: { ...renderPoll(poll), allowed_mentions: { parse: [] } },
  };
}

async function sendEphemeralFollowup(applicationId: string, token: string, content: string): Promise<void> {
  const url = `https://discord.com/api/v10/webhooks/${applicationId}/${token}`;
  const body = JSON.stringify({ content, flags: EPHEMERAL, allowed_mentions: { parse: [] } });
  // 応答が Discord に届く前に送ると 404 になることがあるので、少し待って再送する
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 400 * attempt));
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body });
    if (res.ok) return;
    if (res.status !== 404 && res.status !== 429 && res.status < 500) {
      console.error(`followup failed: ${res.status} ${await res.text()}`);
      return;
    }
  }
  console.error("followup failed after retries");
}

/** モーダルの入力値を探す。旧形式 (Action Row) と新形式 (Label) の両方に対応する */
function findInputValue(components: ModalComponent[], customId: string): string | undefined {
  for (const c of components) {
    if (c.custom_id === customId && typeof c.value === "string") return c.value;
    const nested = [...(c.components ?? []), ...(c.component ? [c.component] : [])];
    const found = findInputValue(nested, customId);
    if (found !== undefined) return found;
  }
  return undefined;
}

function formatDuration(minutes: number): string {
  if (minutes % (24 * 60) === 0) return `${minutes / (24 * 60)}日間`;
  if (minutes % 60 === 0) return `${minutes / 60}時間`;
  return `${minutes}分`;
}

function ephemeral(content: string): InteractionResponse {
  return { type: ResponseType.CHANNEL_MESSAGE, data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] } } };
}
