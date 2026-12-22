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

/** What the Student reads when a save on «Мои данные» fails. The typed values stay in the form. */
export const MY_DATA_REASON = {
  network: "Не удалось сохранить: нет связи с сервером. Нажмите «Сохранить» ещё раз.",
  server: "Не удалось сохранить: сервер не принял данные. Нажмите «Сохранить» ещё раз.",
} as const;

/** What the Student reads when a password change fails. */
export const PASSWORD_REASON = {
  wrong: "Неверный текущий пароль.",
  short: "Новый пароль должен быть не короче 8 символов.",
  long: "Новый пароль должен быть не длиннее 128 символов.",
  network: "Не удалось изменить пароль: нет связи с сервером. Нажмите «Сохранить пароль» ещё раз.",
  server: "Не удалось изменить пароль: ошибка на сервере. Нажмите «Сохранить пароль» ещё раз.",
} as const;
