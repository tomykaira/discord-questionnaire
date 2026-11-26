# discord-questionnaire

Discord サーバー内で X（旧 Twitter）のアンケートのような**匿名投票**ができる Discord アプリ。
Cloudflare Workers + D1 で動く（常駐プロセス・Bot 招待は不要）。

## 使い方

| コマンド | 動作 |
| --- | --- |
| `/question_anon` | モーダルで質問と選択肢（1〜4 個）を入力してアンケートを投稿する |
| `/question_anon 期間:<10分/1時間/6時間/1日/3日/7日>` | 受付期間を指定する（省略時は 1 日） |

- 投稿されたメッセージの選択肢ボタンを押すと投票できる。得票数と割合はメッセージ上で全員にリアルタイム公開される。
- **誰が投票したかは表示しない**。投票した本人にだけ「〇〇に投票しました」と表示される。
- **1 人 1 票**。投票の変更はできない。2 回目に押すと「投票済み」と本人にだけ表示される。
- 締切時刻を過ぎると投票を受け付けない。締切後に最初に誰かがボタンを押した時点でメッセージが結果表示（ボタンなし、最多得票に 🏆）に切り替わる。
  （Bot なしでは 15 分以上前のメッセージを自動で書き換えられないため。締切時刻はメッセージ上に「〇時間前」のように表示される）
- 1 つのチャンネルで複数のアンケートを同時に行える。

## 匿名性について

- 投票者の記録（二重投票防止用）と得票数を**別テーブル**に保存し、「誰がどれに投票したか」は DB にも残さない。
  投票は「投票者の記録」と「選択肢の票数 +1」を 1 トランザクションで行う。
- 投票者はユーザー ID そのものではなく `HMAC-SHA256(VOTER_HASH_KEY, アンケートID:ユーザーID)` で保存する。
  アンケートごとに値が変わるので、アンケートをまたいで同じ人を追跡することもできない。
- 投票時刻も保存しない。ただし得票はリアルタイム公開なので、チャンネルを見張っていれば「押した直後に増えた票」から推測される余地はある。
- アンケートの作成者は Discord の仕様上「〇〇 が /question_anon を使用しました」と表示される。

## 構成

```
Discord ──(HTTPS, Ed25519 署名付き)──▶ Cloudflare Worker (src/index.ts) ──▶ D1 (polls / poll_choices / poll_voters)
```

- `src/index.ts` … Interaction の受信・署名検証・応答
- `src/poll.ts` … D1 上のアンケート操作と投票者のハッシュ化
- `src/render.ts` … メッセージ本文とボタンの生成
- `src/input.ts` … 入力の検証
- `migrations/` … D1 のスキーマ
- `scripts/register-commands.mjs` … スラッシュコマンドの登録

## デプロイ手順

1. **Discord アプリを作る**: <https://discord.com/developers/applications> で New Application を作成し、
   General Information の `APPLICATION ID` と `PUBLIC KEY`、Bot の `TOKEN` を控える。
2. **ローカル設定**: `cp .dev.vars.example .dev.vars` として、控えた値と `VOTER_HASH_KEY`（`openssl rand -hex 32` の出力など）を書き込む。
3. **D1 を作る**:
   ```sh
   npm install
   npx wrangler login
   npx wrangler d1 create discord-questionnaire   # 出力された database_id を wrangler.jsonc に書く（binding は "DB" のまま）
   npm run db:migrate:remote
   ```
4. **Worker をデプロイする**:
   ```sh
   npx wrangler secret put DISCORD_PUBLIC_KEY
   npx wrangler secret put VOTER_HASH_KEY        # .dev.vars と同じ値。運用開始後は変えない（変えると二重投票の判定が効かなくなる）
   npm run deploy                                # https://discord-questionnaire.<subdomain>.workers.dev が発行される
   ```
5. **Interactions Endpoint を設定する**: Developer Portal の General Information > `Interactions Endpoint URL` に
   Worker の URL を入れて保存する（Discord が PING を送って検証する）。
6. **サーバーに招待する**: Installation > Guild Install でスコープ `applications.commands` だけを選び、
   表示されたインストールリンクを開く。Gateway を使わないので `bot` スコープは不要。
7. **コマンドを登録する**: `npm run register`
   （`.dev.vars` で `DISCORD_GUILD_ID` を指定すると、そのサーバーにだけ即時反映される。空ならグローバル登録になる）
   `DISCORD_GUILD_ID` を指定する場合は、先にそのサーバーへ招待しておかないと `403 Missing Access (50001)` になる。

## 開発

```sh
npm run db:migrate:local
npm run dev        # http://localhost:8787
npm run typecheck
npm test
```

Discord から直接ローカルを叩かせる場合は `cloudflared tunnel --url http://localhost:8787` などで公開し、その URL を Interactions Endpoint に設定する。

`wrangler.jsonc` や `.dev.vars` の項目を変えたら `npm run cf-typegen` で `worker-configuration.d.ts` を作り直す。

## コスト

Workers Free（1日10万リクエスト）と D1 Free の範囲で十分に動く。
