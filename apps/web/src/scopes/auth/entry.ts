import { EMAIL_SHAPE, FIELD_LIMITS } from "./myData.ts";
import { ENTRY_FAILURE, ENTRY_REASON } from "./reasons.ts";

/** Which of the two forms the entry sheet shows. */
export type EntryMode = "signIn" | "signUp";

/** The words of the button of each form. */
export const ENTRY_BUTTON = { signIn: "Войти", signUp: "Создать аккаунт" } as const;

/** The shortest password the server takes. */
export const PASSWORD_MIN = 8;

/** The answer to «Кто вы?». It only says where a new account starts: nothing stores it. */
export type EntryRole = "tutor" | "learner";

/** The addresses that open one of the two forms; «/sign-up/tutor» has «Репетитор» chosen already. */
export const ENTRY_ADDRESSES: { path: string; mode: EntryMode; role?: EntryRole }[] = [
  { path: "/sign-in", mode: "signIn" },
  { path: "/sign-up", mode: "signUp" },
  { path: "/sign-up/tutor", mode: "signUp", role: "tutor" },
];

/**
 * What the person typed. Sign-in does not read the name or the role; its «email» holds the e-mail or
 * the login.
 */
export interface EntryValues {
  name: string;
  email: string;
  password: string;
  role?: EntryRole;
}

/** What the sheet says, and the field it is about; without a field it stands above the button. */
export interface EntryProblem {
  field?: keyof EntryValues;
  text: string;
}

/** The first field to fix before anything is sent; null when the form can go. */
export function checkEntry(
  mode: EntryMode,
  { name, email, password, role }: EntryValues,
): EntryProblem | null {
  const problem = (field: keyof EntryValues, text: string) => ({ field, text });
  if (mode === "signUp") {
    if (!role) return problem("role", ENTRY_REASON.roleEmpty);
    if (!name.trim()) return problem("name", ENTRY_REASON.nameEmpty);
    if (!email.trim()) return problem("email", ENTRY_REASON.emailEmpty);
    if (!EMAIL_SHAPE.test(email.trim())) return problem("email", ENTRY_REASON.emailForm);
  } else if (!email.trim()) return problem("email", ENTRY_REASON.signInEmpty);
  if (!password) return problem("password", ENTRY_REASON.passwordEmpty);
  // A short password at sign-in is only a wrong one.
  if (mode === "signUp" && password.length < PASSWORD_MIN)
    return problem("password", ENTRY_REASON.short);
  return null;
}

/** An answer of the auth client: it holds an `error` when the server refused. */
type Answer = Promise<{ error?: { code?: string; status?: number } | null }>;

/** The calls of the auth client the sheet makes, so a test can stand in for them. */
export interface EntryClient {
  signIn: (body: { email: string; password: string }) => Answer;
  signInByLogin: (body: { username: string; password: string }) => Answer;
  signUp: (body: { email: string; password: string; name: string; firstName: string }) => Answer;
}

/** The error codes of the server that have a reason of their own. */
const PROBLEM_BY_CODE = new Map<string, EntryProblem>([
  ["INVALID_EMAIL_OR_PASSWORD", { text: ENTRY_REASON.wrong }],
  ["INVALID_USERNAME_OR_PASSWORD", { text: ENTRY_REASON.wrong }],
  ["USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", { field: "email", text: ENTRY_REASON.taken }],
  ["INVALID_EMAIL", { field: "email", text: ENTRY_REASON.emailForm }],
  ["PASSWORD_TOO_SHORT", { field: "password", text: ENTRY_REASON.short }],
  ["PASSWORD_TOO_LONG", { field: "password", text: ENTRY_REASON.long }],
]);

/** At sign-in, an e-mail or a login of a wrong form is only a wrong one. */
const WRONG_AT_SIGN_IN = new Set([
  "INVALID_EMAIL",
  "INVALID_USERNAME",
  "USERNAME_TOO_SHORT",
  "USERNAME_TOO_LONG",
]);

/** Signs in or makes the account; null when the server did, else what the sheet says. */
export async function sendEntry(
  mode: EntryMode,
  values: EntryValues,
  client: EntryClient,
): Promise<EntryProblem | null> {
  const email = values.email.trim();
  const { password } = values;
  const name = values.name.trim().slice(0, FIELD_LIMITS.firstName);
  const button = ENTRY_BUTTON[mode];
  try {
    // The name of the account is its first name: the menu and «Мои данные» read the latter.
    const { error } =
      mode === "signUp"
        ? await client.signUp({ email, password, name, firstName: name })
        : // A login holds no «@».
          email.includes("@")
          ? await client.signIn({ email, password })
          : await client.signInByLogin({ username: email, password });
    if (!error) return null;
    if (mode === "signIn" && WRONG_AT_SIGN_IN.has(error.code ?? ""))
      return { text: ENTRY_REASON.wrong };
    const known = PROBLEM_BY_CODE.get(error.code ?? "");
    if (known) return known;
    return { text: ENTRY_FAILURE[error.status === 429 ? "tooMany" : "server"](button) };
  } catch {
    return { text: ENTRY_FAILURE.network(button) };
  }
}
