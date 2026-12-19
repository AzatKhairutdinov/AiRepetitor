import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Field, FieldLabel } from "@/components/ui/field.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Banner } from "@/components/kit/banner.tsx";
import { CentredPage } from "@/components/kit/centred-page.tsx";
import { authClient } from "./auth.ts";
import { clearPassword, loadDraft, saveEmail, savePassword } from "./signInDraft.ts";

/** Tells the password manager whether the field holds a known password or a new one. */
const passwordHint = {
  signIn: "current-password",
  signUp: "new-password",
} as const;

export function SignIn() {
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  // What the Student typed comes back after the page was hidden or reloaded.
  const [draft] = useState(loadDraft);
  const [email, setEmail] = useState(draft.email);
  const [password, setPassword] = useState(draft.password);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const result =
      mode === "signIn"
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: email });
    if (result.error) setError(result.error.message ?? "Не получилось войти");
    else clearPassword();
  }

  return (
    <CentredPage title={mode === "signIn" ? "Вход" : "Регистрация"}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor="sign-in-email">Почта</FieldLabel>
          <Input
            id="sign-in-email"
            name="email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              saveEmail(e.target.value);
            }}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="sign-in-password">Пароль</FieldLabel>
          <Input
            id="sign-in-password"
            name="password"
            type="password"
            autoComplete={passwordHint[mode]}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              savePassword(e.target.value);
            }}
            minLength={8}
            required
          />
        </Field>
        <Button type="submit">{mode === "signIn" ? "Войти" : "Зарегистрироваться"}</Button>
      </form>
      {error && <Banner tone="error">{error}</Banner>}
      <Button
        type="button"
        variant="link"
        className="self-center"
        onClick={() => setMode(mode === "signIn" ? "signUp" : "signIn")}
      >
        {mode === "signIn" ? "Нет аккаунта? Зарегистрироваться" : "Уже есть аккаунт? Войти"}
      </Button>
    </CentredPage>
  );
}
