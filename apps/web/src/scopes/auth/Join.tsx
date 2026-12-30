import {
  useInvitationsCreateAccount,
  useInvitationsGetInvitation,
  useInvitationsJoinClass,
  useInvitationsSetPassword,
} from "@airepetitor/contract/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { useParams } from "react-router";
import type { Invitation } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { CentredPage } from "@/components/kit/centred-page.tsx";
import { EntryField, EntrySheet } from "@/components/kit/entry-sheet.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Banner } from "@/components/kit/banner.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { authClient } from "./auth.ts";
import { shownEmail } from "./email.ts";
import { checkEntry, ENTRY_BUTTON, PASSWORD_MIN, sendEntry } from "./entry.ts";
import { entryClient } from "./entryClient.ts";
import { checkNewAccount, checkNewPassword, type JoinProblem, sendByLink } from "./join.ts";
import { ENTRY_FAILURE, FORGOT_PASSWORD } from "./reasons.ts";
import { useSignOut } from "./SignOutButton.tsx";

const JOIN_BUTTON = "Войти в класс";
const SAVE_BUTTON = "Сохранить пароль";
/** A phone keyboard must not change a login. */
const AS_TYPED = { autoCapitalize: "none", autoCorrect: "off", spellCheck: false } as const;

/** The class and its Tutor, as the link names them. */
function ClassHeading({ invitation }: { invitation: Invitation }) {
  return (
    <Text className="wrap-break-word">
      <strong className="block">{invitation.className}</strong>
      {invitation.tutorName}
    </Text>
  );
}

/** The class, and what it gives the learner. */
function ClassInfo({ invitation }: { invitation: Invitation }) {
  return (
    <>
      <ClassHeading invitation={invitation} />
      <Text>Здесь будут конспекты ваших уроков, слова, домашка и тренировки.</Text>
    </>
  );
}

/** What the learner reads before entry. */
function TutorSees() {
  return (
    <>
      <Text>
        Преподаватель увидит, какие домашки вы сделали, в каких правилах ошибаетесь, какие слова не
        даются и сколько дней вы занимались.
      </Text>
      <Text>
        Преподаватель увидит и короткие фразы с вашими ошибками, в том числе из писем. Всё письмо
        преподаватель не увидит.
      </Text>
    </>
  );
}

/** The link under the button of a sheet. */
const Below = ({ onClick, children }: { onClick: () => void; children: string }) => (
  <Button type="button" variant="link" onClick={onClick}>
    {children}
  </Button>
);

/** A full load, so the app starts anew with the session and the notebook of the entry. */
const openPage = (path: string) => window.location.assign(path);

/** The page of the Tutor's link, `/join/:token`. It needs no account. */
export function Join({ open = openPage }: { open?: (path: string) => void }) {
  const { token = "" } = useParams();
  const link = useInvitationsGetInvitation(token);
  const session = authClient.useSession();
  const createAccount = useInvitationsCreateAccount();
  const joinClass = useInvitationsJoinClass();
  const setNewPassword = useInvitationsSetPassword();
  const signOut = useSignOut("link", () => window.location.reload());
  /** «У меня уже есть аккаунт». */
  const [known, setKnown] = useState(false);
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<JoinProblem | null>(null);
  const [sending, setSending] = useState(false);

  const invitation = link.data?.status === 200 ? link.data.data : undefined;
  const user = session.data?.user;

  if (link.isPending || (session.isPending && !user && !sending))
    return (
      <CentredPage>
        <Loading />
      </CentredPage>
    );
  if (!invitation)
    return (
      <CentredPage>
        <Banner tone="error">{ENTRY_FAILURE.network("Повторить")}</Banner>
        <Button type="button" onClick={() => void link.refetch()}>
          Повторить
        </Button>
      </CentredPage>
    );
  if (invitation.state === "dead")
    return (
      <EntrySheet title="Ссылка больше не работает">
        <Text>Она действует 7 дней. Новую может дать только ваш преподаватель.</Text>
        <Button asChild variant="link" size="flush">
          <a href="/">Открыть Bluepen</a>
        </Button>
      </EntrySheet>
    );

  /** Runs one send of the sheet and shows why it did not go through. */
  async function send(event: FormEvent, step: () => Promise<JoinProblem | null>) {
    event.preventDefault();
    setProblem(null);
    setSending(true);
    const found = await step();
    setSending(false);
    setProblem(found);
    if (found?.stale) void link.refetch();
    if (found?.field) document.getElementById(`join-${found.field}`)?.focus();
  }

  async function join(button: string) {
    let path = "";
    const found = await sendByLink(async () => {
      const res = await joinClass.mutateAsync({ token });
      if (res.status === 200) path = `/profiles/${res.data.profileId}`;
      return res;
    }, button);
    if (!found) open(path);
    return found;
  }

  async function create() {
    const wrong = checkNewAccount(login, password);
    if (wrong) return wrong;
    let path = "";
    const found = await sendByLink(async () => {
      const res = await createAccount.mutateAsync({ token, data: { login, password } });
      if (res.status === 201) path = `/profiles/${res.data.profileId}`;
      return res;
    }, JOIN_BUTTON);
    if (!found) open(path);
    return found;
  }

  async function signInAndJoin(): Promise<JoinProblem | null> {
    const values = { name: "", email: login, password };
    const wrong = checkEntry("signIn", values) ?? (await sendEntry("signIn", values, entryClient));
    if (!wrong) return join(ENTRY_BUTTON.signIn);
    const field = wrong.field === "email" ? "login" : "password";
    return { text: wrong.text, ...(wrong.field && { field }) };
  }

  async function reset() {
    const wrong = checkNewPassword(password);
    if (wrong) return wrong;
    const found = await sendByLink(
      () => setNewPassword.mutateAsync({ token, data: { password } }),
      SAVE_BUTTON,
    );
    if (!found) open("/");
    return found;
  }

  /** The value and the message of one field; a change takes the message away. */
  const field = (key: "login" | "password", value: string, keep: (value: string) => void) => ({
    id: `join-${key}`,
    name: key,
    value,
    problem: problem?.field === key ? problem.text : undefined,
    onChange: (event: { target: { value: string } }) => {
      keep(event.target.value);
      setProblem(null);
    },
  });

  const sheet = (props: {
    title?: string;
    action: string;
    step: () => Promise<JoinProblem | null>;
    below?: ReactNode;
    children: ReactNode;
  }) => (
    <EntrySheet
      title={props.title ?? "Приглашение в класс"}
      action={props.action}
      busy={sending}
      problem={problem?.field ? undefined : problem?.text}
      onSubmit={(event) => void send(event, props.step)}
      below={props.below}
    >
      {props.children}
    </EntrySheet>
  );

  const switchForm = (to: boolean) => () => {
    setKnown(to);
    setPassword("");
    setProblem(null);
  };

  if (invitation.state === "reset")
    return sheet({
      title: "Новый пароль",
      action: SAVE_BUTTON,
      step: reset,
      children: (
        <>
          <ClassHeading invitation={invitation} />
          <EntryField
            label="Придумайте новый пароль"
            type="password"
            autoComplete="new-password"
            minLength={PASSWORD_MIN}
            required
            {...field("password", password, setPassword)}
          />
        </>
      ),
    });

  if (user) {
    const names = [user.firstName, user.lastName].filter(Boolean).join(" ");
    return (
      <>
        {sheet({
          action: JOIN_BUTTON,
          step: () => join(JOIN_BUTTON),
          below: signOut.button,
          children: (
            <>
              <ClassInfo invitation={invitation} />
              <Text className="wrap-break-word">
                Вы вошли как {names || user.username || shownEmail(user.email)}. Чтобы открыть класс
                в другом аккаунте, сначала выйдите.
              </Text>
              <TutorSees />
            </>
          ),
        })}
        {signOut.failure}
      </>
    );
  }

  if (invitation.state === "join" && !known)
    return sheet({
      action: JOIN_BUTTON,
      step: create,
      below: <Below onClick={switchForm(true)}>У меня уже есть аккаунт</Below>,
      children: (
        <>
          <ClassInfo invitation={invitation} />
          <EntryField
            label="Придумайте логин"
            autoComplete="username"
            maxLength={30}
            required
            {...AS_TYPED}
            {...field("login", login, setLogin)}
          />
          <EntryField
            label="Придумайте пароль"
            type="password"
            autoComplete="new-password"
            minLength={PASSWORD_MIN}
            required
            {...field("password", password, setPassword)}
          />
          <TutorSees />
        </>
      ),
    });

  return sheet({
    action: ENTRY_BUTTON.signIn,
    step: signInAndJoin,
    // A learner who entered already has an account: there is none to make.
    below: invitation.state === "join" && (
      <Below onClick={switchForm(false)}>Создать новый аккаунт</Below>
    ),
    children: (
      <>
        <ClassInfo invitation={invitation} />
        <Text>Войдите в свой аккаунт, чтобы открыть класс.</Text>
        <EntryField
          label="Почта или логин"
          autoComplete="username"
          required
          {...AS_TYPED}
          {...field("login", login, setLogin)}
        />
        <EntryField
          label="Пароль"
          type="password"
          autoComplete="current-password"
          required
          {...field("password", password, setPassword)}
        />
        {invitation.state === "signIn" && <Text>{FORGOT_PASSWORD}</Text>}
        <TutorSees />
      </>
    ),
  });
}
