CREATE TABLE polls (
  id          TEXT    PRIMARY KEY,   -- ランダム ID（ボタンの custom_id に入る）
  guild_id    TEXT    NOT NULL,
  channel_id  TEXT    NOT NULL,
  question    TEXT    NOT NULL,
  created_by  TEXT    NOT NULL,
  created_at  INTEGER NOT NULL,
  closes_at   INTEGER NOT NULL,      -- 締切時刻 (ms)
  closed_at   INTEGER                -- 締切を確定した時刻。未確定は NULL
);

CREATE TABLE poll_choices (
  poll_id     TEXT    NOT NULL REFERENCES polls (id) ON DELETE CASCADE,
  idx         INTEGER NOT NULL,
  label       TEXT    NOT NULL,
  votes       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (poll_id, idx)
);

-- 二重投票の防止用。「誰が投票したか」だけを持ち、「どれに投票したか」は持たない。
-- 得票は poll_choices.votes の加算だけで記録するので、DB を見ても投票者と選択肢を結び付けられない。
-- 投稿時刻も持たない（時刻から投票先を推測されないため）。
CREATE TABLE poll_voters (
  poll_id     TEXT    NOT NULL REFERENCES polls (id) ON DELETE CASCADE,
  voter_hash  TEXT    NOT NULL,      -- HMAC-SHA256(VOTER_HASH_KEY, poll_id:user_id)
  PRIMARY KEY (poll_id, voter_hash)
);
