import { type FormEvent, useCallback, useState } from "react";
import { matchPath, useLocation, useNavigate } from "react-router";
import { CircledButton } from "@/components/kit/circled.tsx";
import { Doodles } from "@/components/kit/doodles.tsx";
import { EntryField, EntrySheet } from "@/components/kit/entry-sheet.tsx";
import { NotebookCover } from "@/components/kit/notebook-cover.tsx";
import { Button } from "@/components/ui/button.tsx";
import { FieldError } from "@/components/ui/field.tsx";
import { Text } from "@/components/ui/text.tsx";
import { coverSeen, rememberCover, signedInBefore } from "./browserMarks.ts";
import {
  checkEntry,
  ENTRY_ADDRESSES,
  ENTRY_BUTTON,
  type EntryMode,
  type EntryProblem,
  type EntryRole,
  PASSWORD_MIN,
  sendEntry,
} from "./entry.ts";
import { entryClient } from "./entryClient.ts";
import { FIELD_LIMITS } from "./myData.ts";
import {
  clearPassword,
  loadDraft,
  saveEmail,
  saveName,
  savePassword,
  saveRole,
} from "./signInDraft.ts";

/** The two answers to «Кто вы?». */
const ROLES: [EntryRole, string][] = [
  ["tutor", "Репетитор"],
  ["learner", "Ученик"],
];

/** The words of each form. `fill` tells the password manager whether it holds a known password or a new one. */
const FORM = {
  signIn: {
    title: "Вход",
    lead: undefined,
    fill: "current-password",
    other: "Нет аккаунта? Создать",
  },
  signUp: {
    title: "Создать аккаунт",
    lead: "Уроки, слова и домашка в одной тетради",
    fill: "new-password",
    other: "Уже есть аккаунт? Войти",
  },
} as const;

/** What a signed-out person sees: the notebook cover once in a tab, then «Создать аккаунт» or «Вход», as the address says. */
export function SignIn() {
  const navigate = useNavigate();
  const [covered, setCovered] = useState(() => !coverSeen());
  const openCover = useCallback(() => {
    rememberCover();
    setCovered(false);
  }, []);
  const { pathname } = useLocation();
  // An address of one form names the form and may answer «Кто вы?»; only the first draw reads it.
  const address = ENTRY_ADDRESSES.find(({ path }) => matchPath(path, pathname));
  const [mode, setMode] = useState<EntryMode>(
    () => address?.mode ?? (signedInBefore() ? "signIn" : "signUp"),
  );
  // What the person typed comes back after the page was hidden or reloaded.
  const [draft] = useState(loadDraft);
  const [role, setRole] = useState(address?.role ?? draft.role);
  const [name, setName] = useState(draft.name);
  const [email, setEmail] = useState(draft.email);
  const [password, setPassword] = useState(draft.password);
  const [problem, setProblem] = useState<EntryProblem | null>(null);
  const [sending, setSending] = useState(false);
  const form = FORM[mode];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = event.currentTarget.elements;
    const values = { name, email, password, role };
    let found = checkEntry(mode, values);
    if (!found) {
      setProblem(null);
      setSending(true);
      found = await sendEntry(mode, values, entryClient);
      // Also after a success: should the session not arrive, the button still works.
      setSending(false);
    }
    setProblem(found);
    if (found) {
      if (found.field) (fields.namedItem(found.field) as HTMLInputElement | null)?.focus();
      return;
    }
    clearPassword();
    if (mode === "signUp") {
      saveName("");
      saveRole("");
      // A new account starts at the first page, not at the address it happened to open. The session
      // may come first and redirect an entry address: this later step still wins.
      navigate(role === "tutor" ? "/tutor-start" : "/", { replace: true });
    }
  }

  /** The value and the message of one field; a change takes the message away. */
  const field = (
    key: "name" | "email" | "password",
    value: string,
    keep: (value: string) => void,
  ) => ({
    id: `sign-in-${key}`,
    name: key,
    value,
    problem: problem?.field === key ? problem.text : undefined,
    onChange: (event: { target: { value: string } }) => {
      keep(event.target.value);
      setProblem(null);
    },
  });

  return (
    <EntrySheet
      title={form.title}
      lead={form.lead}
      action={ENTRY_BUTTON[mode]}
      busy={sending}
      problem={problem?.field ? undefined : problem?.text}
      onSubmit={submit}
      cover={covered ? <NotebookCover onOpen={openCover} /> : undefined}
      doodles={<Doodles screen="signIn" place="entry" />}
      below={
        <Button
          type="button"
          variant="link"
          onClick={() => {
            setMode(mode === "signIn" ? "signUp" : "signIn");
            setProblem(null);
          }}
        >
          {form.other}
        </Button>
      }
    >
      {mode === "signUp" && (
        <div className="flex flex-col items-start gap-2">
          <Text as="h2" variant="heading">
            Кто вы?
          </Text>
          <div role="group" aria-label="Кто вы?" className="flex flex-wrap gap-6 px-4">
            {ROLES.map(([value, label], i) => (
              <CircledButton
                key={value}
                type="button"
                // The name takes the focus when the question has no answer.
                name={i === 0 ? "role" : undefined}
                aria-pressed={role === value}
                onClick={() => {
                  setRole(value);
                  saveRole(value);
                  setProblem(null);
                }}
              >
                {label}
              </CircledButton>
            ))}
          </div>
          {problem?.field === "role" && <FieldError>{problem.text}</FieldError>}
          <Text variant="muted">Если вы и преподаёте, и учитесь, вторую роль добавите потом.</Text>
        </div>
      )}
      {mode === "signUp" && (
        <EntryField
          label="Имя"
          autoComplete="name"
          maxLength={FIELD_LIMITS.firstName}
          required
          {...field("name", name, (value) => {
            setName(value);
            saveName(value);
          })}
        />
      )}
      <EntryField
        label={mode === "signUp" ? "Почта" : "Почта или логин"}
        type={mode === "signUp" ? "email" : "text"}
        autoComplete="username"
        autoCapitalize="none"
        required
        {...field("email", email, (value) => {
          setEmail(value);
          saveEmail(value);
        })}
      />
      <EntryField
        label="Пароль"
        type="password"
        autoComplete={form.fill}
        minLength={PASSWORD_MIN}
        required
        {...field("password", password, (value) => {
          setPassword(value);
          savePassword(value);
        })}
      />
    </EntrySheet>
  );
}
