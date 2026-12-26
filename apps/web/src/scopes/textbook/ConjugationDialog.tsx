import { useProfilesGetDictionaryWordForms } from "@airepetitor/contract/react-query";
import { Fragment, useState } from "react";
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
  VerbExample,
  VerbExampleCard,
  VerbRowForm,
  VerbShownForm,
  VerbTense,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import type { Entry } from "./dictionary.ts";

/** Puts a target-language text into the script on the screen. */
type Show = (text: string) => string;

/** The window «Спряжение»: the forms of one verb, of the passed tenses or of all of them. */
export function ConjugationDialog({
  profileId,
  word,
  show,
  opener,
  onClose,
}: {
  profileId: string;
  word: Entry;
  show: Show;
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
            {show(forms?.verb ?? word.word)}
          </DialogTitle>
          <DialogDescription>{forms?.translation ?? word.translation}</DialogDescription>
          {forms?.head && (
            <Text variant="small">
              {forms.head.map(({ label, form }, i) => (
                <Fragment key={label ?? form.form}>
                  {i > 0 && " · "}
                  {label && `${label}: `}
                  <Form of={form} show={show} />
                </Fragment>
              ))}
            </Text>
          )}
          {forms?.pair && (
            <Text variant="small" className="wrap-break-word">
              Пара:{" "}
              <span className="font-bold">
                {show(forms.verb)} / {show(forms.pair)}
              </span>
            </Text>
          )}
          {(forms?.gerund || forms?.participle) && (
            <Text variant="small">
              {forms.gerund && (
                <>
                  Gerundio: <Form of={forms.gerund} show={show} />
                </>
              )}
              {forms.gerund && forms.participle && " · "}
              {forms.participle && (
                <>
                  Participio: <Form of={forms.participle} show={show} />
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
            <Forms forms={forms} show={show} />
          ) : (
            <Loading />
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** A form, in red when it does not follow the rule. */
function Form({ of, show }: { of: VerbShownForm; show: Show }) {
  return <span className={cn("font-bold", of.irregular && "text-changed")}>{show(of.form)}</span>;
}

/**
 * The switch «Пройденные» / «Все времена», the cards of the tenses, and at the bottom the sources of
 * the forms. «Пройденные» has the tenses that «Учебник» teaches; «Все времена» has every tense. A
 * Spanish, Serbian, French or German card has a table by person, in its group, and can have an
 * example under it on a passed tense. An English verb has a row of forms above its cards, and a card
 * has an example only.
 */
function Forms({ forms, show }: { forms: DictionaryWordForms; show: Show }) {
  const tenses = forms.groups.flatMap((group) => group.tenses);
  const passed = (forms.cards ?? tenses).filter((tense) => tense.passed);
  const [chosen, setChosen] = useState<"passed" | "all">();
  // Until the Learner chooses, «Все времена» opens only when no tense is passed.
  const shown = chosen ?? (passed.length ? "passed" : "all");
  const inTables = tenses.filter((tense) => shown === "all" || tense.passed);
  const red = [
    forms.gerund,
    forms.participle,
    ...(forms.row ?? []),
    ...(forms.head ?? []).map((head) => head.form),
    ...inTables.flatMap((tense) => tense.forms),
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
      {forms.row && <RowOfForms forms={forms.row} show={show} />}
      {shown === "passed" && !passed.length ? (
        <Text variant="muted">В «Учебнике» пока нет времён.</Text>
      ) : forms.cards ? (
        <ExampleCards
          cards={forms.cards.filter((card) => shown === "all" || card.passed)}
          show={show}
        />
      ) : shown === "all" ? (
        forms.groups.map((group) => (
          <section key={group.title}>
            <Text as="h3" variant="muted" className="mb-2 font-semibold">
              {group.title}
            </Text>
            <Cards tenses={group.tenses} heading="h4" show={show} />
          </section>
        ))
      ) : (
        <Cards tenses={inTables} heading="h3" show={show} />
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

/** The forms of an English verb, each with a short note. */
function RowOfForms({ forms, show }: { forms: VerbRowForm[]; show: Show }) {
  return (
    <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-5">
      {forms.map((form) => (
        <li key={form.note} className="min-w-0">
          {/* `box-border`: with no base reset, `h-full` alone adds the padding on top of it. */}
          <Card className="box-border h-full gap-0 wrap-break-word">
            <Text as="span" variant="heading">
              <Form of={form} show={show} />
            </Text>
            <CardDescription>{form.note}</CardDescription>
          </Card>
        </li>
      ))}
    </ul>
  );
}

/** The cards of the tenses of an English verb: the name and the example. No example yet, no card. */
function ExampleCards({ cards, show }: { cards: VerbExampleCard[]; show: Show }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {cards.map(
        ({ name, example }) =>
          example && (
            <Card key={name} className="min-w-0 gap-2">
              <CardHeader>
                <Text as="h3" variant="subheading">
                  {name}
                </Text>
              </CardHeader>
              <Example of={example} show={show} />
            </Card>
          ),
      )}
    </div>
  );
}

/** The sentence of a card with its marked form, and the translation under it. */
function Example({ of, show }: { of: VerbExample; show: Show }) {
  return (
    <Text variant="small" className="wrap-break-word">
      {show(of.before)}
      <Mark>{show(of.form)}</Mark>
      {show(of.after)}
      <span className="block text-muted-foreground">{of.translation}</span>
    </Text>
  );
}

interface CardProps {
  heading: "h3" | "h4";
  show: Show;
}

function Cards({ tenses, heading, show }: CardProps & { tenses: VerbTense[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {tenses.map((tense) => (
        <TenseCard key={tense.name} tense={tense} heading={heading} show={show} />
      ))}
    </div>
  );
}

function TenseCard({ tense, heading, show }: CardProps & { tense: VerbTense }) {
  return (
    <Card className="min-w-0 gap-2">
      <CardHeader>
        <Text as={heading} variant="subheading">
          {show(tense.name)}
        </Text>
        <CardDescription>{tense.use}</CardDescription>
      </CardHeader>
      <Table>
        <TableBody>
          {tense.forms.map((form) => (
            <TableRow key={form.person}>
              <TableHead scope="row" variant="row">
                {show(form.person)}
              </TableHead>
              <TableCell className="wrap-break-word">
                <Form of={form} show={show} />
                {form.note && ` (${form.note})`}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {tense.example && <Example of={tense.example} show={show} />}
    </Card>
  );
}
