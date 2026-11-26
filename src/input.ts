export const MIN_CHOICES = 1;
export const MAX_CHOICES = 4;
export const MAX_QUESTION_LENGTH = 500;
/** ボタンのラベルの上限が 80 文字なので、選択肢もそれに合わせる */
export const MAX_CHOICE_LENGTH = 80;

export const DEFAULT_DURATION_MINUTES = 24 * 60;
export const MAX_DURATION_MINUTES = 7 * 24 * 60;

export type PollInput =
  | { ok: true; question: string; choices: string[] }
  | { ok: false; error: string };

/** モーダルの入力を検証する。空欄の選択肢は詰め、前後の空白は除去する。 */
export function parsePollInput(rawQuestion: string, rawChoices: (string | undefined)[]): PollInput {
  const question = rawQuestion.trim();
  if (question === "") return { ok: false, error: "質問を入力してください。" };
  if (question.length > MAX_QUESTION_LENGTH) {
    return { ok: false, error: `質問は ${MAX_QUESTION_LENGTH} 文字以内にしてください。` };
  }

  const choices = rawChoices.map((c) => (c ?? "").trim()).filter((c) => c !== "");
  if (choices.length < MIN_CHOICES) {
    return { ok: false, error: "選択肢を入力してください。" };
  }
  if (choices.length > MAX_CHOICES) {
    return { ok: false, error: `選択肢は ${MAX_CHOICES} つまでです。` };
  }
  if (choices.some((c) => c.length > MAX_CHOICE_LENGTH)) {
    return { ok: false, error: `選択肢は ${MAX_CHOICE_LENGTH} 文字以内にしてください。` };
  }
  if (new Set(choices).size !== choices.length) {
    return { ok: false, error: "同じ選択肢が複数あります。" };
  }
  return { ok: true, question, choices };
}

/** スラッシュコマンドの期間オプション（分）。未指定・範囲外は既定値にする。 */
export function normalizeDuration(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value)) return DEFAULT_DURATION_MINUTES;
  if (value < 1 || value > MAX_DURATION_MINUTES) return DEFAULT_DURATION_MINUTES;
  return value;
}
