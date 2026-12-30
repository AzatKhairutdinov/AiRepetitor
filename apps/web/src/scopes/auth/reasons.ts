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

/** What the person reads when «Мои данные» could not be read. */
export const MY_DATA_LOAD_REASON =
  "Не удалось загрузить данные: сервер не ответил. Нажмите «Повторить».";

/** What the Student reads when a password change fails. */
export const PASSWORD_REASON = {
  wrong: "Неверный текущий пароль.",
  short: "Новый пароль должен быть не короче 8 символов.",
  long: "Новый пароль должен быть не длиннее 128 символов.",
  network: "Не удалось изменить пароль: нет связи с сервером. Нажмите «Сохранить пароль» ещё раз.",
  server: "Не удалось изменить пароль: ошибка на сервере. Нажмите «Сохранить пароль» ещё раз.",
} as const;

/** What a learner of a class reads when no link sets their password: on a link and under «Пароль». */
export const FORGOT_PASSWORD =
  "Забыли пароль? Напишите преподавателю: новый пароль даст владелец приложения.";

/** What the person reads on the entry sheet when a field or the server's answer stops them. Each names one action. */
export const ENTRY_REASON = {
  roleEmpty: "Обведите, кто вы",
  nameEmpty: "Впишите имя",
  signInEmpty: "Впишите почту или логин",
  loginEmpty: "Придумайте логин",
  loginForm: "Логин – от 3 до 30 латинских букв, цифр, точек или знаков «_».",
  newPasswordEmpty: "Придумайте пароль",
  emailEmpty: "Впишите почту",
  emailForm: "Проверьте почту: нужен вид name@example.com",
  passwordEmpty: "Впишите пароль",
  short: "Пароль короче 8 символов. Впишите пароль длиннее.",
  long: "Пароль длиннее 128 символов. Впишите пароль короче.",
  wrong: "Неверная почта, логин или пароль. Проверьте их и нажмите «Войти» ещё раз.",
  taken: "Эта почта уже занята. Нажмите «Уже есть аккаунт? Войти».",
} as const;

/** What the person reads when adding an e-mail on «Мои данные» fails. The typed address stays. */
export const EMAIL_REASON = {
  empty: ENTRY_REASON.emailEmpty,
  form: ENTRY_REASON.emailForm,
  taken: "Эту почту добавить нельзя: возможно, она уже занята. Впишите другую.",
  network: "Не удалось добавить почту: нет связи с сервером. Нажмите «Добавить почту» ещё раз.",
  server: "Не удалось добавить почту: ошибка на сервере. Нажмите «Добавить почту» ещё раз.",
} as const;

/** What the person reads when a send from the entry sheet fails for no fault of theirs; `button` is the button to press. */
export const ENTRY_FAILURE = {
  network: (button: string) => `Нет связи с сервером. Нажмите «${button}» ещё раз.`,
  server: (button: string) => `Ошибка на сервере. Нажмите «${button}» ещё раз.`,
  tooMany: (button: string) =>
    `Слишком много попыток. Подождите минуту и нажмите «${button}» ещё раз.`,
} as const;
