import type { PollView } from "./render";

export interface NewPoll {
  guildId: string;
  channelId: string;
  createdBy: string;
  question: string;
  choices: string[];
  closesAt: number;
}

/** アンケートを作成して ID を返す。ID は推測されにくいランダム文字列。 */
export async function createPoll(db: D1Database, poll: NewPoll, now: number): Promise<string> {
  const id = randomId();
  await db.batch([
    db
      .prepare(
        `INSERT INTO polls (id, guild_id, channel_id, question, created_by, created_at, closes_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
      )
      .bind(id, poll.guildId, poll.channelId, poll.question, poll.createdBy, now, poll.closesAt),
    // 選択肢を JSON 配列で渡し、1文でまとめて INSERT する
    db
      .prepare("INSERT INTO poll_choices (poll_id, idx, label) SELECT ?1, j.key, j.value FROM json_each(?2) j")
      .bind(id, JSON.stringify(poll.choices)),
  ]);
  return id;
}

export interface StoredPoll extends PollView {
  closedAt: number | null;
}

export async function getPoll(db: D1Database, id: string): Promise<StoredPoll | null> {
  const [pollRes, choicesRes] = await db.batch([
    db.prepare("SELECT question, closes_at, closed_at FROM polls WHERE id = ?1").bind(id),
    db.prepare("SELECT label, votes FROM poll_choices WHERE poll_id = ?1 ORDER BY idx").bind(id),
  ]);
  const row = pollRes?.results[0] as { question: string; closes_at: number; closed_at: number | null } | undefined;
  if (!row) return null;
  const choices = (choicesRes?.results ?? []) as { label: string; votes: number }[];
  return {
    id,
    question: row.question,
    choices,
    closesAt: row.closes_at,
    closedAt: row.closed_at,
    closed: row.closed_at !== null,
  };
}

/** 締切を確定する（すでに確定済みなら何もしない）。 */
export async function closePoll(db: D1Database, id: string, now: number): Promise<void> {
  await db.prepare("UPDATE polls SET closed_at = ?2 WHERE id = ?1 AND closed_at IS NULL").bind(id, now).run();
}

export type VoteResult = "voted" | "duplicate" | "closed";

/**
 * 1票を記録する。投票者の記録と得票の加算は同じトランザクションで行う。
 * 投票者は (poll_id, voter_hash) の主キーで一意なので、二重投票は UNIQUE 制約で弾かれ、加算も巻き戻る。
 */
export async function castVote(
  db: D1Database,
  pollId: string,
  voterHash: string,
  idx: number,
  now: number,
): Promise<VoteResult> {
  const isOpen = "EXISTS (SELECT 1 FROM polls WHERE id = ?1 AND closed_at IS NULL AND closes_at > ?3)";
  try {
    const [inserted] = await db.batch([
      db
        .prepare(`INSERT INTO poll_voters (poll_id, voter_hash) SELECT ?1, ?2 WHERE ${isOpen}`)
        .bind(pollId, voterHash, now),
      db
        .prepare(`UPDATE poll_choices SET votes = votes + 1 WHERE poll_id = ?1 AND idx = ?2 AND ${isOpen}`)
        .bind(pollId, idx, now),
    ]);
    return (inserted?.meta.changes ?? 0) > 0 ? "voted" : "closed";
  } catch (e) {
    if (String(e).includes("UNIQUE constraint failed")) return "duplicate";
    throw e;
  }
}

/** 投票者 ID をアンケートごとに異なる値へ変換する。鍵がなければ元の ID は復元できない。 */
export async function hashVoter(key: string, pollId: string, userId: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(`${pollId}:${userId}`));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomId(): string {
  const alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  // 62 種類なので剰余の偏りはわずか。ID の一意性には影響しない
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
}
