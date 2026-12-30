import { useProfilesListProfiles } from "@airepetitor/contract/react-query";
import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import { Banner } from "@/components/kit/banner.tsx";
import { DetailPage } from "@/components/kit/detail-page.tsx";
import { Glass } from "@/components/kit/glass.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Field, FieldLabel } from "@/components/ui/field.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Text } from "@/components/ui/text.tsx";
import type {
  ClassNotebook,
  Profile,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { notebookName } from "@/shared/labels.ts";
import { useStartProfileId } from "@/shared/lastOpened.ts";
import { DownloadButton } from "../lifecycle/index.ts";
import { authClient } from "./auth.ts";
import { addEmail, changePassword, FIELD_LIMITS, type MyDataValues, saveMyData } from "./myData.ts";
import {
  EMAIL_REASON,
  FORGOT_PASSWORD,
  MY_DATA_LOAD_REASON,
  MY_DATA_REASON,
  PASSWORD_REASON,
} from "./reasons.ts";

/** What a learner reads under «Пароль»: how to get a new one without an e-mail. */
const NEW_PASSWORD = {
  tutor: "Забудете пароль – попросите у преподавателя новую ссылку для входа.",
  owner: FORGOT_PASSWORD,
} as const;

/** What the page shows of the account. An account with only a login has no `email`. */
type Account = { email?: string | undefined; login?: string | undefined } & {
  [K in keyof MyDataValues]?: string | null;
};

interface MyDataPageProps {
  account: Account;
  /** Saves the fields. A test gives its own; the app calls the auth client. */
  update?: Parameters<typeof saveMyData>[1];
  /** Changes the password. A test gives its own; the app calls the auth client. */
  change?: Parameters<typeof changePassword>[1];
  /** Adds an e-mail. A test gives its own; the app calls the auth client. */
  changeEmail?: Parameters<typeof addEmail>[1];
  /** The e-mail that the account has now, read after it was added. */
  readEmail?: Parameters<typeof addEmail>[2];
  /** The address of the learner side, for a Tutor. */
  learnerSide?: string;
  /** Who gives a learner of a class a new password. */
  newPasswordFrom?: keyof typeof NEW_PASSWORD;
  /** The own notebooks, a former class notebook included. */
  profiles?: readonly Profile[];
  /** The classes the person learns in. */
  classes?: readonly ClassNotebook[];
  /** A learner of a class with no own notebook: the page asks for no phone, country or language. */
  classOnly?: boolean;
}

/** The fields of the account and «Сохранить». */
function AccountForm({
  account,
  update,
  classOnly,
}: Required<Pick<MyDataPageProps, "account" | "update" | "classOnly">>) {
  const [values, setValues] = useState<MyDataValues>(() => ({
    firstName: account.firstName ?? "",
    lastName: account.lastName ?? "",
    phone: account.phone ?? "",
    country: account.country ?? "",
  }));
  const [state, setState] = useState<"saving" | Awaited<ReturnType<typeof saveMyData>> | null>(
    null,
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    setState("saving");
    setState(await saveMyData(values, update));
  }

  const field = (key: keyof MyDataValues, label: string, autoComplete: string, type = "text") => (
    <Field>
      <FieldLabel htmlFor={`my-data-${key}`}>{label}</FieldLabel>
      <Input
        id={`my-data-${key}`}
        name={key}
        type={type}
        autoComplete={autoComplete}
        maxLength={FIELD_LIMITS[key]}
        value={values[key]}
        onChange={(e) => {
          setValues({ ...values, [key]: e.target.value });
          // The message is about the values before this change.
          setState((s) => (s === "saving" ? s : null));
        }}
      />
    </Field>
  );

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {field("firstName", "Имя", "given-name")}
      {field("lastName", "Фамилия", "family-name")}
      <Field>
        <Text variant="small" className="font-medium">
          {account.email ? "Почта" : "Логин"}
        </Text>
        <Text className="break-all">{account.email ?? account.login}</Text>
      </Field>
      {!classOnly && (
        <>
          {field("phone", "Телефон, если хотите", "tel", "tel")}
          {field("country", "Страна", "country-name")}
          <Field>
            <FieldLabel htmlFor="my-data-language">Родной язык</FieldLabel>
            {/* The only choice for now, so the account does not store it. */}
            <Select value="ru">
              <SelectTrigger id="my-data-language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ru">Русский</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </>
      )}
      <Button type="submit" disabled={state === "saving"}>
        Сохранить
      </Button>
      {state === "saved" && <Banner>Данные сохранены.</Banner>}
      {(state === "network" || state === "server") && (
        <Banner tone="error">{MY_DATA_REASON[state]}</Banner>
      )}
    </form>
  );
}

/** The field that gives an account with only a login its e-mail, and then says it was added. */
function EmailForm({
  missing,
  changeEmail,
  readEmail,
}: { missing: boolean } & Required<Pick<MyDataPageProps, "changeEmail" | "readEmail">>) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"saving" | Awaited<ReturnType<typeof addEmail>> | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setState("saving");
    setState(await addEmail(email, changeEmail, readEmail));
  }

  // The added address takes the form away, so the message outlives it.
  if (!missing && state !== "added") return null;
  return (
    <Glass className="p-4 md:p-6">
      {state === "added" ? (
        <Banner>Почта добавлена.</Banner>
      ) : (
        // No check of the browser: it would show its own message in place of ours.
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="my-data-email">Добавьте почту</FieldLabel>
            <Input
              id="my-data-email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setState((s) => (s === "saving" ? s : null));
              }}
            />
          </Field>
          <Button type="submit" variant="outline" disabled={state === "saving"}>
            Добавить почту
          </Button>
          {state && state !== "saving" && <Banner tone="error">{EMAIL_REASON[state]}</Banner>}
        </form>
      )}
    </Glass>
  );
}

/** The classes of the person and what their Tutor sees. */
function ClassSheet({ classes }: { classes: readonly ClassNotebook[] }) {
  return (
    <Glass className="flex flex-col gap-2 p-4 md:p-6">
      <Text as="h2" className="font-bold">
        Мой класс
      </Text>
      {classes.map((c) => (
        <Text key={c.id}>
          <span className="font-bold">{c.className}</span>
          <br />
          Преподаватель: {c.tutorName}
        </Text>
      ))}
      <Text as="h2" className="pt-4 font-bold">
        Что видит преподаватель
      </Text>
      <Text>
        Какие домашки вы сделали, в каких правилах ошибаетесь, какие слова не даются и сколько дней
        вы занимались. Преподаватель увидит и короткие фразы с вашими ошибками, в том числе из
        писем. Всё письмо преподаватель не увидит. Ошибки хранятся 60 дней.
      </Text>
    </Glass>
  );
}

/** The current and the new password. The page shows neither as text. */
function PasswordForm({ change }: Required<Pick<MyDataPageProps, "change">>) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [state, setState] = useState<"saving" | Awaited<ReturnType<typeof changePassword>> | null>(
    null,
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    setState("saving");
    const result = await changePassword({ currentPassword, newPassword }, change);
    if (result === "changed") {
      setCurrentPassword("");
      setNewPassword("");
    }
    setState(result);
  }

  // No `minLength`: the browser would show its own message in place of ours.
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 pt-4">
      <Field>
        <FieldLabel htmlFor="my-data-current-password">Текущий пароль</FieldLabel>
        <Input
          id="my-data-current-password"
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          required
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="my-data-new-password">Новый пароль</FieldLabel>
        <Input
          id="my-data-new-password"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          required
        />
      </Field>
      <Button type="submit" disabled={state === "saving"}>
        Сохранить пароль
      </Button>
      {state === "changed" && <Banner>Пароль изменён.</Banner>}
      {state && state !== "saving" && state !== "changed" && (
        <Banner tone="error">{PASSWORD_REASON[state]}</Banner>
      )}
    </form>
  );
}

/** The page «Мои данные» of one account. */
export function MyDataPage({
  account,
  update = (values) => authClient.updateUser(values),
  change = (body) => authClient.changePassword(body),
  changeEmail = (body) => authClient.changeEmail(body),
  readEmail = () => Promise.resolve(account.email),
  learnerSide,
  newPasswordFrom,
  profiles = [],
  classes = [],
  classOnly = false,
}: MyDataPageProps) {
  // The notebooks to download, each under its name in the window of the name. A class that the
  // person teaches is in neither list.
  const notebooks = [...profiles, ...classes].map((n) => ({
    id: n.id,
    language: n.language,
    name: notebookName(n),
  }));
  return (
    <DetailPage title="Мои данные" titleSize="sheet" className="mx-auto w-full max-w-xl">
      <Glass className="p-4 md:p-6">
        <AccountForm account={account} update={update} classOnly={classOnly} />
      </Glass>
      <EmailForm missing={!account.email} changeEmail={changeEmail} readEmail={readEmail} />
      <Glass className="p-4 md:p-6">
        {newPasswordFrom && (
          <div className="flex flex-col gap-2 pb-6">
            <Text as="h2" className="font-bold">
              Пароль
            </Text>
            <Text>{NEW_PASSWORD[newPasswordFrom]}</Text>
          </div>
        )}
        <Collapsible className="flex flex-col">
          <CollapsibleTrigger asChild>
            <Button type="button" variant="outline">
              Изменить пароль
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <PasswordForm change={change} />
          </CollapsibleContent>
        </Collapsible>
      </Glass>
      {classes.length > 0 && <ClassSheet classes={classes} />}
      {notebooks.length > 0 && (
        // With nothing to download the button is not there, and its sheet goes with it.
        <Glass className="p-4 empty:hidden md:p-6">
          <DownloadButton target={{ part: "notebook", notebooks }} />
        </Glass>
      )}
      {learnerSide && (
        <Glass className="flex flex-col items-start gap-2 p-4 md:p-6">
          <Text as="h2" className="font-bold">
            Вы и сами учите язык?
          </Text>
          <Text>Загружайте свои уроки и занимайтесь по ним, как ученик.</Text>
          <Button asChild variant="link" size="flush">
            <Link to={learnerSide}>Открыть сторону ученика</Link>
          </Button>
        </Glass>
      )}
    </DetailPage>
  );
}

/** «Мои данные» of the signed-in account. */
export function MyData() {
  const session = authClient.useSession();
  const { data: res, isError, refetch } = useProfilesListProfiles();
  const list = res?.status === 200 ? res.data : undefined;
  const lastId = useStartProfileId([...(list?.items ?? []), ...(list?.classes ?? [])]);
  // The e-mail and the login come from the list: the session of a login holds an internal address.
  if (!session.data || (!list && !res && !isError)) return <Loading />;
  if (!list)
    return (
      <DetailPage title="Мои данные" titleSize="sheet" className="mx-auto w-full max-w-xl">
        <Banner tone="error">{MY_DATA_LOAD_REASON}</Banner>
        <Button type="button" onClick={() => void refetch()}>
          Повторить
        </Button>
      </DetailPage>
    );
  // The learner side opens with the last notebook, else with the choice of a language.
  const learnerSide = lastId ? `/profiles/${lastId}` : "/languages";
  return (
    <MyDataPage
      key={session.data.user.id}
      account={{ ...session.data.user, email: list.email, login: list.login }}
      readEmail={async () => {
        const { data } = await refetch({ throwOnError: true });
        return data?.status === 200 ? data.data.email : undefined;
      }}
      learnerSide={list.tutor ? learnerSide : undefined}
      newPasswordFrom={list.newPasswordFrom}
      profiles={list.items}
      classes={list.classes}
      classOnly={list.classes.length > 0 && list.items.length === 0 && !list.tutor}
    />
  );
}
