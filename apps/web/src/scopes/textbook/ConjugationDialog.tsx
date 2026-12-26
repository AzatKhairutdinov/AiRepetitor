import { useProfilesGetDictionaryWordForms } from "@airepetitor/contract/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { Banner } from "@/components/kit/banner.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardDescription, CardHeader } from "@/components/ui/card.tsx";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { Mark } from "@/shared/study/parts.tsx";
import type {
  DictionaryWordForms,
  VerbShownForm,
  VerbTense,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import type { Entry } from "./dictionary.ts";

/** The window «Спряжение»: the forms of one verb, of the passed tenses or of all of them. */
export function ConjugationDialog({
  profileId,
  word,
  opener,
  onClose,
}: {
  profileId: string;
  word: Entry;
  /** The button that opened the window and gets the focus back. */
  opener: HTMLElement;
  onClose: () => void;
}) {
  const { data: res, isError, refetch } = useProfilesGetDictionaryWordForms(profileId, word.id);
  const forms = res?.status === 200 ? res.data : undefined;
  const failed = (isError && !res) || (res !== undefined && res.status !== 200);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        variant="window"
        closeLabel="Закрыть"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener.focus({ preventScroll: true });
        }}
      >
        <DialogHeader className="border-b border-ivory-line py-4 pr-14 pl-4 md:pl-8">
          <DialogTitle size="large" className="wrap-break-word">
            {forms?.verb ?? word.word}
          </DialogTitle>
          <DialogDescription>{forms?.translation ?? word.translation}</DialogDescription>
          {forms && (
            <Text variant="small">
              {forms.gerund && (
                <>
                  Gerundio: <Form of={forms.gerund} />
                </>
              )}
              {forms.gerund && forms.participle && " · "}
              {forms.participle && (
                <>
                  Participio: <Form of={forms.participle} />
                </>
              )}
            </Text>
          )}
        </DialogHeader>
        <DialogBody>
          {failed ? (
            <div className="flex flex-col items-start gap-3">
              <Banner tone="error">
                {res?.status === 404 ? res.data.message : "Не удалось загрузить формы глагола."}
              </Banner>
              <Button type="button" onClick={() => void refetch()}>
                Повторить
              </Button>
            </div>
          ) : forms ? (
            <Forms forms={forms} />
          ) : (
            <Loading />
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** A form, in red when it does not follow the rule. */
function Form({ of }: { of: VerbShownForm }) {
  return <span className={cn("font-bold", of.irregular && "text-changed")}>{of.form}</span>;
}

/**
 * The switch «Пройденные» / «Все времена», the cards of the tenses, and at the bottom the sources of
 * the forms. «Пройденные» has the tenses that «Учебник» teaches; «Все времена» has every tense, in
 * its group. A card of a passed tense can have an example under its forms.
 */
function Forms({ forms }: { forms: DictionaryWordForms }) {
  const every = forms.groups.flatMap((group) => group.tenses);
  const passed = every.filter((tense) => tense.passed);
  const [chosen, setChosen] = useState<"passed" | "all">();
  // Until the Learner chooses, «Все времена» opens only when no tense is passed.
  const shown = chosen ?? (passed.length ? "passed" : "all");
  const red = [
    forms.gerund,
    forms.participle,
    ...(shown === "all" ? every : passed).flatMap((tense) => tense.forms),
  ].some((form) => form?.irregular);
  return (
    <div className="flex flex-col gap-5">
      <div role="group" aria-label="Какие времена показать" className="flex gap-2">
        {(["passed", "all"] as const).map((choice) => (
          <Button
            key={choice}
            type="button"
            size="sm"
            variant={shown === choice ? "default" : "outline"}
            aria-pressed={shown === choice}
            onClick={() => setChosen(choice)}
          >
            {choice === "passed" ? "Пройденные" : "Все времена"}
          </Button>
        ))}
      </div>
      {red && (
        <Text variant="small">
          <span className="font-bold text-changed">Красным</span> отмечено то, что не по правилу.
        </Text>
      )}
      {shown === "all" ? (
        forms.groups.map((group) => (
          <section key={group.title}>
            <Text as="h3" variant="muted" className="mb-2 font-semibold">
              {group.title}
            </Text>
            <Cards tenses={group.tenses} heading="h4" />
          </section>
        ))
      ) : passed.length ? (
        <Cards tenses={passed} heading="h3" />
      ) : (
        <Text variant="muted">В «Учебнике» пока нет времён.</Text>
      )}
      <footer className="flex flex-col items-start gap-1">
        {forms.credits.map((credit) => (
          <Text key={credit} variant="caption" className="wrap-break-word">
            {credit}
          </Text>
        ))}
        {/* A new tab, so that the window and the place in «Словарь» stay. */}
        <Button asChild variant="link" size="inline" className="-ml-2.5">
          <Link to="credits" target="_blank">
            Все источники и лицензии
          </Link>
        </Button>
      </footer>
    </div>
  );
}

function Cards({ tenses, heading }: { tenses: VerbTense[]; heading: "h3" | "h4" }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {tenses.map((tense) => (
        <TenseCard key={tense.name} tense={tense} heading={heading} />
      ))}
    </div>
  );
}

function TenseCard({ tense, heading }: { tense: VerbTense; heading: "h3" | "h4" }) {
  return (
    <Card className="min-w-0 gap-2">
      <CardHeader>
        <Text as={heading} variant="subheading">
          {tense.name}
        </Text>
        <CardDescription>{tense.use}</CardDescription>
      </CardHeader>
      <Table>
        <TableBody>
          {tense.forms.map((form) => (
            <TableRow key={form.person}>
              <TableHead scope="row" variant="row">
                {form.person}
              </TableHead>
              <TableCell className="wrap-break-word">
                <Form of={form} />
                {form.note && ` (${form.note})`}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {tense.example && (
        <Text variant="small" className="wrap-break-word">
          {tense.example.before}
          <Mark>{tense.example.form}</Mark>
          {tense.example.after}
          <span className="block text-muted-foreground">{tense.example.translation}</span>
        </Text>
      )}
    </Card>
  );
}
