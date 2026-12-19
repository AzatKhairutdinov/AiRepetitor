/** What the Student reads when a sign-out fails (`.claude/rules/fallbacks.md`). */
export const SIGN_OUT_REASON = {
  title: "Не удалось выйти",
  /** The call got no answer: the network is down. */
  network: "Не удалось выйти: нет связи с сервером. Нажмите «Повторить».",
  /** The server answered with an error. */
  server: "Не удалось выйти: сервер не ответил. Нажмите «Повторить».",
} as const;

/** Why a sign-out failed. */
export type SignOutFailure = "network" | "server";
