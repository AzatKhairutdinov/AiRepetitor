import { useProfilesGetDictionaryWordForms } from "@airepetitor/contract/react-query";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Banner } from "@/components/kit/banner.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Spread, SpreadFull, SpreadRow } from "@/components/kit/spread.tsx";
import { UnderlineTabs } from "@/components/kit/underline-tabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { Mark } from "@/shared/study/parts.tsx";
import type {
  DictionaryWordForms,
  VerbExample,
  VerbShownForm,
  VerbTense,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import type { Entry } from "@/shared/dictionaryWords.ts";

/** Puts a target-language text into the script on the screen. */
type Show = (text: string) => string;

/** Which tenses the page shows. */
const CHOICES = [
  { id: "passed", name: "Пройденные" },
  { id: "all", name: "Все времена" },
];

/**
 * «Спряжение», on two sheets in place of the words: the forms of one verb, of the passed tenses or of
 * all of them. «Пройденные» has the tenses that «Учебник» teaches; «Все времена» has every tense.
 */
export function ConjugationView({
  profileId,
  word,
  show,
  wide,
  onBack,
}: {
  profileId: string;
  word: Entry;
  show: Show;
  /** Two sheets: «Вернуться в словарь» stands on the right one, else above the verb. */
  wide: boolean;
  onBack: () => void;
}) {
  const { data: res, isError, refetch } = useProfilesGetDictionaryWordForms(profileId, word.id);
  const forms = res?.status === 200 ? res.data : undefined;
  const failed = (isError && !res) || (res !== undefined && res.status !== 200);
  const [chosen, setChosen] = useState<string>();
  const view = useRef<HTMLElement>(null);
  useEffect(() => view.current?.focus({ preventScroll: true }), []);

  const tenses = forms?.groups.flatMap((group) => group.tenses) ?? [];
  const passed = (forms?.cards ?? tenses).some((tense) => tense.passed);
  // Until the Learner chooses, «Все времена» opens only when no tense is passed.
  const shown = chosen ?? (passed ? "passed" : "all");
  const red = [
    forms?.gerund,
    forms?.participle,
    ...(forms?.row ?? []),
    ...(forms?.head ?? []).map((head) => head.form),
    ...tenses.filter((tense) => shown === "all" || tense.passed).flatMap((tense) => tense.forms),
  ].some((form) => form?.irregular);
  const verb = show(forms?.verb ?? word.word);
  const back = (
    <Button type="button" variant="link" size="underline" onClick={onBack}>
      Вернуться в словарь
    </Button>
  );

  return (
    <main
      ref={view}
      tabIndex={-1}
      aria-label={`Спряжение: ${verb}`}
      className="min-w-0 focus-visible:outline-0"
      onKeyDown={(event) => {
        if (event.key === "Escape") onBack();
      }}
    >
      <Spread>
        <SpreadRow
          left={
            <div className="flex flex-col items-start gap-2">
              {!wide && back}
              <Text as="h1" variant="hero" className="text-primary wrap-anywhere">
                {verb}
              </Text>
              <Text variant="lead">{forms?.translation ?? word.translation}</Text>
              {forms?.head && (
                <Text>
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
                <Text className="wrap-break-word">
                  Пара:{" "}
                  <span className="font-bold">
                    {show(forms.verb)} / {show(forms.pair)}
                  </span>
                </Text>
              )}
              {(forms?.gerund || forms?.participle) && (
                <Text>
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
              {failed ? (
                <>
                  <Banner tone="error">
                    {res?.status === 404 ? res.data.message : "Не удалось загрузить формы глагола."}
                  </Banner>
                  <Button type="button" onClick={() => void refetch()}>
                    Повторить
                  </Button>
                </>
              ) : forms ? (
                <UnderlineTabs
                  label="Какие времена показать"
                  tabs={CHOICES}
                  value={shown}
                  onChange={setChosen}
                />
              ) : (
                <Loading />
              )}
            </div>
          }
          right={
            <div className="flex flex-col items-start gap-2">
              {wide && back}
              {red && (
                <Text>
                  <span className="font-bold text-changed">Красным</span> отмечено то, что не по
                  правилу.
                </Text>
              )}
            </div>
          }
        />
        {forms && <Forms forms={forms} all={shown === "all"} passed={passed} show={show} />}
      </Spread>
    </main>
  );
}

/** A form, in red when it does not follow the rule. */
function Form({ of, show }: { of: VerbShownForm; show: Show }) {
  return <span className={cn("font-bold", of.irregular && "text-changed")}>{show(of.form)}</span>;
}

/**
 * The tenses, two in a row of the sheets, and at the bottom the sources of the forms. A Spanish,
 * Serbian, French or German tense has a table by person, in its group, and can have an example under
 * it on a passed tense. An English verb has a row of forms above its tenses, and a tense has an example
 * only: with no example yet it is not there.
 */
function Forms({
  forms,
  all,
  passed,
  show,
}: {
  forms: DictionaryWordForms;
  /** «Все времена», not «Пройденные». */
  all: boolean;
  /** «Учебник» teaches at least one tense of the verb. */
  passed: boolean;
  show: Show;
}) {
  const table = (heading: "h3" | "h4") => (tense: VerbTense) => (
    <Tense tense={tense} heading={heading} show={show} />
  );
  return (
    <>
      {forms.row && (
        <SpreadFull className="mt-6">
          <ul className="-mx-2 my-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-5">
            {forms.row.map((form) => (
              // The paper of a form covers the fold of the sheets.
              <li key={form.note} className="min-w-0 rounded-md bg-card p-2 wrap-break-word">
                <Text as="span" variant="heading">
                  <Form of={form} show={show} />
                </Text>
                <Text variant="muted">{form.note}</Text>
              </li>
            ))}
          </ul>
        </SpreadFull>
      )}
      {!all && !passed ? (
        <SpreadRow
          className="mt-6"
          left={<Text variant="muted">В «Учебнике» пока нет времён.</Text>}
        />
      ) : forms.cards ? (
        <Pairs
          items={forms.cards.filter((card) => (all || card.passed) && card.example)}
          render={({ name, example }) => (
            <div className="min-w-0">
              <Text as="h3" variant="subheading">
                {name}
              </Text>
              {example && <Example of={example} show={show} />}
            </div>
          )}
        />
      ) : all ? (
        forms.groups.map((group) => (
          <section key={group.title}>
            <SpreadRow
              className="mt-8"
              left={
                <Text as="h3" variant="muted" className="font-semibold">
                  {group.title}
                </Text>
              }
            />
            <Pairs items={group.tenses} render={table("h4")} />
          </section>
        ))
      ) : (
        <Pairs
          items={forms.groups.flatMap((group) => group.tenses).filter((tense) => tense.passed)}
          render={table("h3")}
        />
      )}
      <SpreadFull className="mt-8 flex flex-col items-start gap-2">
        {forms.credits.map((credit) => (
          <Text key={credit} variant="caption" className="relative bg-card wrap-break-word">
            {credit}
          </Text>
        ))}
        {/* A new tab, so that this page and the place in «Словарь» stay. */}
        <Button asChild variant="link" size="underline">
          <Link to="credits" target="_blank">
            Все источники и лицензии
          </Link>
        </Button>
      </SpreadFull>
    </>
  );
}

/** One row of the sheets for each two tenses: the two start level, whatever stands under one. */
function Pairs<T extends { name: string }>({
  items,
  render,
}: {
  items: T[];
  render: (item: T) => ReactNode;
}) {
  return items.map((first, i) => {
    if (i % 2 !== 0) return null;
    const second = items[i + 1];
    return (
      <SpreadRow
        key={first.name}
        ruled
        className="mt-6"
        left={render(first)}
        right={second && render(second)}
      />
    );
  });
}

/** The sentence of a tense with its marked form, and the translation under it. */
function Example({ of, show }: { of: VerbExample; show: Show }) {
  return (
    <Text className="mt-2 wrap-break-word">
      {show(of.before)}
      <Mark>{show(of.form)}</Mark>
      {show(of.after)}
      <span className="block text-sm text-muted-foreground">{of.translation}</span>
    </Text>
  );
}

function Tense({ tense, heading, show }: { tense: VerbTense; heading: "h3" | "h4"; show: Show }) {
  return (
    <div className="min-w-0">
      <Text as={heading} variant="subheading">
        {show(tense.name)}
      </Text>
      <Text variant="muted" className="mb-2">
        {tense.use}
      </Text>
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
    </div>
  );
}
