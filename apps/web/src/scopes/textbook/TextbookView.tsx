import { Fragment, useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import type {
  DigestExample,
  RuleFork,
  RuleView,
  Textbook,
  TextbookEntry,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Doodles } from "@/components/kit/doodles.tsx";
import { Picker } from "@/components/kit/picker.tsx";
import { RuleCheck } from "@/components/kit/rule-check.tsx";
import { Spread, SpreadBar, SpreadFull, SpreadRow, SpreadTitle } from "@/components/kit/spread.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import type { RuleChecks } from "@/shared/ruleChecks.ts";
import { ScriptToggle, useSerbianScript } from "@/shared/serbian/script.tsx";
import {
  Examples,
  Lines,
  Paragraph,
  RuleTable,
  RuleViewParts,
  StudyArticle,
  StudyHeading,
  blockDomId,
} from "@/shared/study/parts.tsx";
import { listedExamples } from "@/shared/study/listed.ts";
import {
  type Line,
  Target,
  TargetLanguageProvider,
  WordSource,
  oneLine,
} from "@/shared/study/target.tsx";
import { jumpTo, useTopicScroll } from "@/shared/topicScroll.ts";

/** A link in the text: the blue of the design, not the browser's. */
const linkClass = "text-primary";

/** A heading for a screen reader and paper only: on screen the topic list names the Section. */
const unseenClass = "sr-only print:not-sr-only";

/** Where a Topic starts in the notebook. */
const topicDomId = (topicId: string) => `topic-${topicId}`;

/**
 * The Textbook of a Profile as one long notebook: every Section and Topic, under a list of the Topics
 * that stays on top and names the one on screen (ADR 0065). With `topicId` the notebook opens at that
 * Topic, and paper gets that Topic only. «см. также» leads to the Entry it names. Each Entry has
 * «Здесь ошибка», except one that comes only from closed class lessons. A tap on a word of the studied
 * language opens its translation. A read-only notebook gives no `checks`: it has no «Здесь ошибка»
 * and no «В словарь».
 */
export function TextbookView({
  textbook,
  serbian,
  profileId,
  topicId,
  checks,
  download,
}: {
  textbook: Textbook;
  serbian: boolean;
  profileId: string;
  topicId?: string;
  checks?: RuleChecks;
  /** «Скачать» of «Учебник», under its title. */
  download?: React.ReactNode;
}) {
  const [script, setScript] = useSerbianScript();
  const { hash, key } = useLocation();
  const topics = textbook.sections.flatMap((s) =>
    s.topics.map((t) => ({ ...t, sectionTitle: s.title })),
  );
  const { onScreen, scrollTo } = useTopicScroll(topics.map((t) => topicDomId(t.id)));
  /** The Topic of the address. */
  const linked = topics.find((t) => t.id === topicId);
  const linkedDomId = linked && topicDomId(linked.id);

  // A link to a rule shows that rule, a link to a Topic its start. The shell puts another page at
  // its start.
  useEffect(() => {
    if (hash) jumpTo(hash.slice(1));
    else if (linkedDomId) scrollTo(linkedDomId);
  }, [hash, key, linkedDomId, scrollTo]);

  const whole = `/profiles/${profileId}/textbook`;
  /** The address of an Entry: in the whole notebook, or at the Topic of the Entry. */
  const entryPath = (id: string) => {
    const own = topics.find((t) => t.entries.some((e) => e.id === id));
    const page = topicId === undefined || !own ? whole : `${whole}/${own.id}`;
    return `${page}#${blockDomId(id)}`;
  };

  const items = topics.map((t) => ({
    id: topicDomId(t.id),
    label: t.title,
    group: t.sectionTitle,
    current: topicDomId(t.id) === onScreen,
  }));

  return (
    <TargetLanguageProvider
      cyrillic={serbian && script === "cyrillic"}
      profileId={profileId}
      canAdd={checks !== undefined}
    >
      <Spread>
        <StudyArticle aria-label="Учебник" className="max-w-none leading-6 wrap-break-word">
          {/* Tables follow the width of the sheets. */}
          <div className="@container/sheet">
            <SpreadRow
              className={cn(linked && "print:hidden")}
              left={
                <>
                  <Text as="h1" variant="sheetTitle" className="print:text-base print:leading-6">
                    Учебник
                  </Text>
                  <div className="mt-2 empty:hidden print:hidden">{download}</div>
                </>
              }
              right={
                serbian && (
                  <div className="flex justify-end print:hidden">
                    <ScriptToggle script={script} onChange={setScript} />
                  </div>
                )
              }
              printsRight={false}
            />
            {topics.length === 0 ? (
              <SpreadFull>
                <Paragraph>Здесь появится всё, что вы прошли, после первого материала.</Paragraph>
              </SpreadFull>
            ) : (
              <>
                {topicId !== undefined && !linked && (
                  <SpreadFull className="print:hidden">
                    <Paragraph>Такой темы в учебнике нет. Выберите тему в списке.</Paragraph>
                  </SpreadFull>
                )}
                <SpreadBar className="mt-4">
                  <Picker items={items} onChoose={scrollTo}>
                    <span className="sr-only">Тема: </span>
                    {items.find((item) => item.current)?.label}
                  </Picker>
                </SpreadBar>
              </>
            )}
            {textbook.sections.map((section) => (
              <section key={section.key}>
                <StudyHeading as="h2" className={cn(unseenClass, linked && "print:hidden")}>
                  {section.title}
                </StudyHeading>
                {section.topics.map((topic) => (
                  <section
                    key={topic.id}
                    id={topicDomId(topic.id)}
                    className={cn(
                      "mt-6 scroll-mt-16",
                      linked && linked.id !== topic.id && "print:hidden",
                    )}
                  >
                    {/* The page of one Topic has no other heading on paper. */}
                    {linked?.id === topic.id && (
                      <SpreadFull className="hidden print:block">
                        <Text variant="muted">Учебник · {section.title}</Text>
                      </SpreadFull>
                    )}
                    {/* A word of the name is asked about with the first rule under it. */}
                    <WordSource entryId={topic.entries[0]?.id} topic={topic.title}>
                      <SpreadTitle>
                        <Text
                          as="h3"
                          className="m-0 font-bold wrap-anywhere text-sheet-heading print:break-after-avoid print:text-base print:leading-normal"
                        >
                          <Target text={topic.title} asWritten />
                        </Text>
                      </SpreadTitle>
                    </WordSource>
                    {topic.entries.map((entry, i) => (
                      <Entry
                        key={entry.id}
                        entry={entry}
                        ruled={i > 0}
                        entryPath={entryPath}
                        checks={checks}
                      />
                    ))}
                  </section>
                ))}
              </section>
            ))}
          </div>
        </StudyArticle>
        <Doodles screen="textbook" place="margin" />
      </Spread>
    </TargetLanguageProvider>
  );
}

/**
 * The two forms of a fork, one on each sheet: the form, when to take it and its example. The two
 * share their rows, so the lines of the two sheets start level. A narrow window shows one under the
 * other.
 */
function Contrast({
  branches,
  examples,
  lines,
}: {
  branches: RuleFork["branches"];
  examples: readonly DigestExample[];
  /** The line of each label and form, after that of the question. */
  lines: readonly Line[];
}) {
  return (
    <SpreadFull>
      <ul className="m-0 grid list-none gap-y-2 p-0 spread:grid-cols-2 spread:gap-x-24 print:grid-cols-2 print:gap-x-8">
        {branches.map((branch, i) => {
          const example = examples.find((e) => e.target === branch.example);
          return (
            <li
              key={i}
              data-slot="contrast-form"
              className="row-span-3 grid grid-rows-subgrid wrap-anywhere print:break-inside-avoid"
            >
              {/* `self-start`: a form of one line keeps its place beside a form of two lines. Stretched
                  to the shared row, it would centre its text and move down. */}
              <p className="m-0 box-border min-h-12 content-center self-start py-1 text-3xl leading-8 font-extrabold text-primary print:min-h-0 print:py-0 print:leading-12">
                <Target text={branch.form} line={lines[2 * i + 2]} />
              </p>
              <p className="m-0">
                <Target text={branch.label} line={lines[2 * i + 1]} />
              </p>
              {example ? (
                <Examples examples={[example]} point stacked />
              ) : (
                <p className="my-2 font-semibold text-primary">
                  <Target text={branch.example} />
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </SpreadFull>
  );
}

/** The words of a picture as a list: each form and its caption. */
function PictureWords({ marks }: { marks: NonNullable<RuleView["picture"]> }) {
  const lines = oneLine(marks.flatMap((m) => [m.form, m.caption]));
  return (
    <ul className="m-0 my-2 list-none p-0">
      {marks.map((mark, i) => (
        <li
          key={i}
          data-slot="picture-word"
          className="grid min-h-12 grid-cols-2 items-center gap-x-4 wrap-anywhere print:min-h-0 print:break-inside-avoid"
        >
          <span className="font-semibold text-primary">
            <Target text={mark.form} line={lines[2 * i]} />
          </span>
          <span className="text-muted-foreground">
            <Target text={mark.caption} line={lines[2 * i + 1]} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * One Entry on the two sheets. On the left one stands what explains it: its view, or the text of an
 * old Entry, which stays in sight. On the right one stand its examples, its exceptions, «Почему?»,
 * «Здесь ошибка» and «См. также». A fork of two forms stands across both sheets, between the title
 * and the rest. The examples that the rows of a `simple` table or the branches of a fork show are
 * not listed again. A picture shows its words only: no drawing shows.
 */
function Entry({
  entry,
  ruled,
  entryPath,
  checks,
}: {
  entry: TextbookEntry;
  /** A thin line over the Entry: each one of a Topic but the first, which stands under its name. */
  ruled: boolean;
  entryPath: (id: string) => string;
  checks?: RuleChecks;
}) {
  const [open, setOpen] = useState(false);
  const { rule, view, table, examples, angles, seeAlso } = entry;
  const exceptions = view ? (entry.exceptions ?? []) : [];
  const compared = view?.fork?.branches.length === 2 ? view.fork : undefined;
  const comparedLines = oneLine(
    compared ? [compared.question, ...compared.branches.flatMap((b) => [b.label, b.form])] : [],
  );
  const listed = listedExamples(entry);

  // One line is 48 px high and two are 72 px, so what follows stays on the squares of the sheet.
  const title = (
    <Text
      as="h4"
      className="m-0 py-3 text-lg leading-6 font-bold wrap-anywhere text-sheet-heading print:break-after-avoid print:py-0 print:text-sm print:leading-normal"
    >
      <Target text={entry.title} asWritten />
    </Text>
  );
  const explanation = view ? (
    <div className="print:break-inside-avoid">
      <RuleViewParts
        view={compared ? { ...view, fork: undefined } : view}
        examples={examples}
        beside={listed}
        drawing={false}
      />
      {view.picture && <PictureWords marks={view.picture} />}
      {table && <RuleTable table={table} view="table" inColumn className="bg-sheet" />}
    </div>
  ) : (
    <>
      {rule.map((p, i) => (
        <Paragraph key={i}>
          <Target text={p} asWritten />
        </Paragraph>
      ))}
      {/* A plain ground, so the grid does not cross the table. */}
      {table && <RuleTable table={table} inColumn className="bg-sheet" />}
      {angles.map((a, i) => (
        <div key={i}>
          <Text as="h5" className="mt-4 mb-1 text-base font-bold print:mt-3">
            <Target text={a.heading} asWritten />
          </Text>
          <Text className="mb-2">
            <Target text={a.text} asWritten />
          </Text>
        </div>
      ))}
    </>
  );
  const aside = (
    <div className="wrap-anywhere">
      <Examples examples={listed} point={view !== undefined} stacked />
      {exceptions.length > 0 && (
        <>
          <Text as="h5" className="mt-4 mb-0 text-base font-bold print:mt-3">
            Исключения
          </Text>
          <Lines lines={exceptions} />
        </>
      )}
      {view && (rule.length > 0 || angles.length > 0) && (
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleTrigger asChild>
            <Button variant="tint" size="sm" className="print:hidden">
              Почему?
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            {rule.map((p, i) => (
              <Paragraph key={i} className="mt-2 mb-0">
                <Target text={p} />
              </Paragraph>
            ))}
            {angles.map((a, i) => (
              <div key={i}>
                <Text as="h5" className="mt-4 mb-1 text-base font-bold print:mt-3">
                  <Target text={a.heading} asWritten />
                </Text>
                <Text className="mb-2">
                  <Target text={a.text} />
                </Text>
              </div>
            ))}
          </CollapsibleContent>
        </Collapsible>
      )}
      {checks && !entry.closed && (
        <RuleCheck
          checkId={entry.checkId}
          check={(note) => checks.check(entry.id, note)}
          takeBack={checks.takeBack}
          show={(text) => <Target text={text} />}
        />
      )}
      {seeAlso.length > 0 && (
        <Paragraph className="text-muted-foreground">
          См. также:{" "}
          {seeAlso.map((s, i) => (
            <Fragment key={s.id}>
              {i > 0 && ", "}
              <Link to={entryPath(s.id)} className={linkClass}>
                {s.title}
              </Link>
            </Fragment>
          ))}
        </Paragraph>
      )}
    </div>
  );
  const printsRight = listed.length > 0 || exceptions.length > 0 || seeAlso.length > 0 || open;

  return (
    <WordSource entryId={entry.id} topic={entry.title}>
      <section id={blockDomId(entry.id)} className="mt-4 scroll-mt-16">
        {compared ? (
          <>
            <SpreadRow
              ruled={ruled}
              left={
                <>
                  {title}
                  <p className="my-2 font-bold">
                    <Target text={compared.question} line={comparedLines[0]} />
                  </p>
                </>
              }
              printsRight={false}
            />
            <Contrast branches={compared.branches} examples={examples} lines={comparedLines} />
            <SpreadRow left={explanation} right={aside} printsRight={printsRight} />
          </>
        ) : (
          <SpreadRow
            ruled={ruled}
            left={
              <>
                {title}
                {explanation}
              </>
            }
            right={aside}
            printsRight={printsRight}
          />
        )}
      </section>
    </WordSource>
  );
}
