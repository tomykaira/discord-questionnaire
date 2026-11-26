// スラッシュコマンドを Discord に登録する。
// 使い方: npm run register   （.dev.vars から環境変数を読む）
const { DISCORD_APPLICATION_ID, DISCORD_TOKEN, DISCORD_GUILD_ID } = process.env;
if (!DISCORD_APPLICATION_ID || !DISCORD_TOKEN) {
  console.error("DISCORD_APPLICATION_ID と DISCORD_TOKEN を設定してください");
  process.exit(1);
}

// 値は分。src/input.ts の MAX_DURATION_MINUTES（7日）以内にすること
const durations = [
  { name: "10 minutes", ja: "10分", value: 10 },
  { name: "1 hour", ja: "1時間", value: 60 },
  { name: "6 hours", ja: "6時間", value: 360 },
  { name: "1 day", ja: "1日", value: 1440 },
  { name: "3 days", ja: "3日", value: 4320 },
  { name: "7 days", ja: "7日", value: 10080 },
];

const commands = [
  {
    name: "question_anon",
    description: "Create an anonymous poll",
    description_localizations: { ja: "匿名アンケートを作成する" },
    contexts: [0], // サーバー内のみ
    integration_types: [0], // サーバーにインストールして使う
    options: [
      {
        type: 4, // INTEGER
        name: "duration",
        name_localizations: { ja: "期間" },
        description: "How long the poll stays open (default: 1 day)",
        description_localizations: { ja: "投票を受け付ける期間（省略時は1日）" },
        required: false,
        choices: durations.map(({ name, ja, value }) => ({ name, name_localizations: { ja }, value })),
      },
    ],
  },
];

const base = `https://discord.com/api/v10/applications/${DISCORD_APPLICATION_ID}`;
const url = DISCORD_GUILD_ID ? `${base}/guilds/${DISCORD_GUILD_ID}/commands` : `${base}/commands`;

const res = await fetch(url, {
  method: "PUT",
  headers: { Authorization: `Bot ${DISCORD_TOKEN}`, "Content-Type": "application/json" },
  body: JSON.stringify(commands),
});
if (!res.ok) {
  console.error(`登録に失敗しました: ${res.status}`, await res.text());
  process.exit(1);
}
console.log(`登録しました (${DISCORD_GUILD_ID ? `guild ${DISCORD_GUILD_ID}` : "global"})`);
