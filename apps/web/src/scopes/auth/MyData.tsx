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
import { useStartProfileId } from "@/shared/lastOpened.ts";
import { authClient } from "./auth.ts";
import { shownEmail } from "./email.ts";
import { changePassword, FIELD_LIMITS, type MyDataValues, saveMyData } from "./myData.ts";
import { MY_DATA_REASON, PASSWORD_REASON } from "./reasons.ts";

/** What a learner reads under «Пароль»: how to get a new one without an e-mail. */
const NEW_PASSWORD = {
  tutor: "Забудете пароль – попросите у преподавателя новую ссылку для входа.",
  owner: "Забыли пароль? Напишите преподавателю: новый пароль даст владелец приложения.",
} as const;

/** What the page shows of the account. */
type Account = { email: string; username?: string | null } & {
  [K in keyof MyDataValues]?: string | null;
};

interface MyDataPageProps {
  account: Account;
  /** Saves the fields. A test gives its own; the app calls the auth client. */
  update?: Parameters<typeof saveMyData>[1];
  /** Changes the password. A test gives its own; the app calls the auth client. */
  change?: Parameters<typeof changePassword>[1];
  /** The address of the learner side, for a Tutor. */
  learnerSide?: string;
  /** Who gives a learner of a class a new password. */
  newPasswordFrom?: keyof typeof NEW_PASSWORD;
}

/** The fields of the account and «Сохранить». */
function AccountForm({ account, update }: Required<Pick<MyDataPageProps, "account" | "update">>) {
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

  // An account with only a login has no e-mail to show.
  const email = shownEmail(account.email);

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
          {email ? "Почта" : "Логин"}
        </Text>
        <Text className="break-all">{email ?? account.username}</Text>
      </Field>
      {field("phone", "Номер телефона", "tel", "tel")}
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
  learnerSide,
  newPasswordFrom,
}: MyDataPageProps) {
  return (
    <DetailPage title="Мои данные" titleSize="sheet" className="mx-auto w-full max-w-xl">
      <Glass className="p-4 md:p-6">
        <AccountForm account={account} update={update} />
      </Glass>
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
  const res = useProfilesListProfiles().data;
  const list = res?.status === 200 ? res.data : undefined;
  const lastId = useStartProfileId([...(list?.items ?? []), ...(list?.classes ?? [])]);
  if (!session.data) return <Loading />;
  // The learner side opens with the last notebook, else with the choice of a language.
  const learnerSide = lastId ? `/profiles/${lastId}` : "/languages";
  return (
    <MyDataPage
      key={session.data.user.id}
      account={session.data.user}
      learnerSide={list?.tutor ? learnerSide : undefined}
      newPasswordFrom={list?.newPasswordFrom}
    />
  );
}
