import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Field, FieldLabel } from "@/components/ui/field.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Banner } from "@/components/kit/banner.tsx";
import { ListPage } from "@/components/kit/list-page.tsx";
import { authClient } from "../auth.ts";

export function SignIn() {
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const result =
      mode === "signIn"
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: email });
    if (result.error) setError(result.error.message ?? "Не получилось войти");
  }

  return (
    <ListPage title={mode === "signIn" ? "Вход" : "Регистрация"} className="max-w-sm">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor="sign-in-email">Почта</FieldLabel>
          <Input
            id="sign-in-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="sign-in-password">Пароль</FieldLabel>
          <Input
            id="sign-in-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            required
          />
        </Field>
        <Button type="submit" className="self-start">
          {mode === "signIn" ? "Войти" : "Зарегистрироваться"}
        </Button>
      </form>
      {error && <Banner tone="error">{error}</Banner>}
      <Button
        type="button"
        variant="link"
        className="self-start"
        onClick={() => setMode(mode === "signIn" ? "signUp" : "signIn")}
      >
        {mode === "signIn" ? "Нет аккаунта? Зарегистрироваться" : "Уже есть аккаунт? Войти"}
      </Button>
    </ListPage>
  );
}
