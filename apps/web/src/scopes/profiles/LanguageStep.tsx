import { useListLanguages } from "@airepetitor/contract/react-query";
import { type FormEvent, useState } from "react";
import { Doodles } from "@/components/kit/doodles.tsx";
import { Tick } from "@/components/kit/drawn.tsx";
import { EntrySheet } from "@/components/kit/entry-sheet.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/utils.ts";
import type { LanguageCode } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { SignOutButton } from "../auth/index.ts";

/** The languages the first step offers, in this order. */
const OFFERED: LanguageCode[] = ["es", "en", "sr", "fr", "de"];

interface Props {
  /** The language chosen before. */
  saved?: LanguageCode;
  /** Saves the choice and goes on; throws when it could not be saved. */
  onContinue: (code: LanguageCode) => Promise<void>;
}

/** «Какой язык вы учите?», step 1 of 2. */
export function LanguageStep({ saved, onContinue }: Props) {
  const languages = useListLanguages();
  const [chosen, setChosen] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [failed, setFailed] = useState(false);

  const items = languages.data?.status === 200 ? languages.data.data.items : undefined;
  const offered = OFFERED.flatMap((code) => items?.find((l) => l.code === code) ?? []);
  const listFailed = languages.isError || (languages.data && !items);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (listFailed) return void languages.refetch();
    if (busy || !items) return;
    if (!chosen) return setProblem("Выберите язык");
    setBusy(true);
    setProblem(undefined);
    try {
      await onContinue(chosen);
    } catch {
      setProblem("Не удалось сохранить выбор: нет связи с сервером. Нажмите «Повторить».");
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <EntrySheet
      title="Какой язык вы учите?"
      step={{ n: 1, of: 2 }}
      doodles={<Doodles screen="language" place="entry" />}
      action={failed || listFailed ? "Повторить" : "Дальше"}
      busy={busy || languages.isFetching}
      problem={
        listFailed
          ? "Не удалось загрузить список языков: нет связи с сервером. Нажмите «Повторить»."
          : problem
      }
      onSubmit={(e) => void submit(e)}
      below={<SignOutButton variant="link" />}
    >
      {languages.isPending && <Loading />}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {offered.map((l) => (
          <li key={l.code}>
            <Button
              type="button"
              variant="tick"
              size="tick"
              aria-pressed={chosen === l.code}
              onClick={() => {
                setChosen(l.code);
                setProblem(undefined);
              }}
            >
              {l.name}
              <Tick className={cn(chosen !== l.code && "invisible")} />
            </Button>
          </li>
        ))}
      </ul>
    </EntrySheet>
  );
}
