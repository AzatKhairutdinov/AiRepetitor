import {
  getTutorClassesListClassesQueryKey,
  useListLanguages,
  useTutorClassesCreateClass,
} from "@airepetitor/contract/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import { CircledButton } from "@/components/kit/circled.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Spread, SpreadRow } from "@/components/kit/spread.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Field, FieldError, FieldLabel } from "@/components/ui/field.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Text } from "@/components/ui/text.tsx";
import { OFFERED_LANGUAGES } from "@/shared/labels.ts";
import type { ClassLanguage } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Failure } from "./Failure.tsx";
import { readFailure, sendFailure } from "./reasons.ts";

/** «Первый класс» and «Новый класс»: the name of the class and its language. */
export function ClassForm({ first = false }: { first?: boolean }) {
  const [name, setName] = useState("");
  const [language, setLanguage] = useState<ClassLanguage>();
  // What the form lacks shows after «Завести класс» and goes as soon as it is there.
  const [asked, setAsked] = useState(false);
  const [problem, setProblem] = useState<string>();
  const languages = useListLanguages();
  const createClass = useTutorClassesCreateClass();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const noName = asked && !name.trim();
  const noLanguage = asked && !language;
  const unread = readFailure(languages.data, languages.isError);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setAsked(true);
    setProblem(undefined);
    if (!name.trim() || !language || createClass.isPending) return;
    let id = "";
    const reason = await sendFailure(async () => {
      const res = await createClass.mutateAsync({ data: { name: name.trim(), language } });
      if (res.status === 201) id = res.data.id;
      return res;
    });
    if (reason) return setProblem(reason);
    // The class is in the list before its page asks for it.
    await queryClient.invalidateQueries({ queryKey: getTutorClassesListClassesQueryKey() });
    void navigate(`/tutor/classes/${id}`);
  }

  return (
    <Spread>
      <form noValidate onSubmit={(e) => void submit(e)}>
        <SpreadRow
          left={
            <div className="flex flex-col gap-4">
              <Text as="h1" variant="sheetTitle">
                {first ? "Первый класс" : "Новый класс"}
              </Text>
              <Field className="mt-8">
                <FieldLabel htmlFor="class-name">Название</FieldLabel>
                <Input
                  id="class-name"
                  variant="entry"
                  maxLength={100}
                  placeholder="Испанский A2"
                  aria-invalid={noName}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                {noName && <FieldError>Впишите название</FieldError>}
              </Field>
              <Text variant="muted">
                Для частного ученика заведите отдельный класс и назовите его по имени.
              </Text>
            </div>
          }
          right={
            <div className="flex flex-col items-start gap-4">
              <Text as="h2" variant="heading">
                Какой язык
              </Text>
              {unread !== undefined && (
                <Failure reason={unread} onRetry={() => void languages.refetch()} />
              )}
              {unread === undefined && !languages.data && <Loading />}
              <div role="group" aria-label="Какой язык" className="flex flex-wrap gap-6 px-4">
                {OFFERED_LANGUAGES.map((code) => {
                  const found = languages.data?.data.items.find((l) => l.code === code);
                  return (
                    found && (
                      <CircledButton
                        key={code}
                        type="button"
                        aria-pressed={language === code}
                        onClick={() => setLanguage(code)}
                      >
                        {found.name}
                      </CircledButton>
                    )
                  );
                })}
              </div>
              {noLanguage && <FieldError>Обведите язык</FieldError>}
              {problem && <Failure reason={problem} />}
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <Button type="submit" disabled={createClass.isPending}>
                  Завести класс
                </Button>
                {!first && (
                  <Button asChild variant="link" size="flush">
                    <Link to="/tutor">Отмена</Link>
                  </Button>
                )}
              </div>
            </div>
          }
        />
      </form>
    </Spread>
  );
}
