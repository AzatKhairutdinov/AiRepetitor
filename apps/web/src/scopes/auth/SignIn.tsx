import { type FormEvent, useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { Doodles } from "@/components/kit/doodles.tsx";
import { EntryField, EntrySheet } from "@/components/kit/entry-sheet.tsx";
import { NotebookCover } from "@/components/kit/notebook-cover.tsx";
import { Button } from "@/components/ui/button.tsx";
import { authClient } from "./auth.ts";
import { coverSeen, rememberCover, signedInBefore } from "./browserMarks.ts";
import {
  checkEntry,
  ENTRY_BUTTON,
  type EntryClient,
  type EntryMode,
  type EntryProblem,
  PASSWORD_MIN,
  sendEntry,
} from "./entry.ts";
import { FIELD_LIMITS } from "./myData.ts";
import { clearPassword, loadDraft, saveEmail, saveName, savePassword } from "./signInDraft.ts";

const client: EntryClient = {
  signIn: (body) => authClient.signIn.email(body),
  signUp: (body) => authClient.signUp.email(body),
};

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

/** What a signed-out person sees: the notebook cover once in a tab, then «Создать аккаунт» or «Вход». */
export function SignIn() {
  const navigate = useNavigate();
  const [covered, setCovered] = useState(() => !coverSeen());
  const openCover = useCallback(() => {
    rememberCover();
    setCovered(false);
  }, []);
  const [mode, setMode] = useState<EntryMode>(() => (signedInBefore() ? "signIn" : "signUp"));
  // What the person typed comes back after the page was hidden or reloaded.
  const [draft] = useState(loadDraft);
  const [name, setName] = useState(draft.name);
  const [email, setEmail] = useState(draft.email);
  const [password, setPassword] = useState(draft.password);
  const [problem, setProblem] = useState<EntryProblem | null>(null);
  const [sending, setSending] = useState(false);
  const form = FORM[mode];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = event.currentTarget.elements;
    const values = { name, email, password };
    let found = checkEntry(mode, values);
    if (!found) {
      setProblem(null);
      setSending(true);
      found = await sendEntry(mode, values, client);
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
      // A new account starts at the first page, not at the address it happened to open.
      navigate("/", { replace: true });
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
        label="Почта"
        type="email"
        autoComplete="username"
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
