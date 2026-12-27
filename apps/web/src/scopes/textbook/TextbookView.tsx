import { Fragment, useEffect, useMemo } from "react";
import { Link, useLocation } from "react-router";
import type {
  Dictionary,
  DigestWord,
  RuleCheckResult,
  RuleTakeBack,
  RuleView,
  Textbook,
  TextbookEntry,
  TextbookSection,
  TextbookTopic,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { glassClass } from "@/components/kit/glass.tsx";
import { RuleCheck } from "@/components/kit/rule-check.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { rulesLabel } from "@/shared/labels.ts";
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
import { Target, TargetLanguageProvider } from "@/shared/study/target.tsx";

/** Words with hints: those of «Словарь». A word that is not there gets no hint. */
function hintWords(dictionary?: Dictionary): DigestWord[] {
  return (dictionary?.topics ?? []).flatMap((t) =>
    t.words.map((w) => ({ word: w.word, translation: w.translation })),
  );
}

/** What «Здесь ошибка» calls. Each rejects when no answer came. */
export interface RuleChecks {
  check: (entryId: string, note?: string) => Promise<RuleCheckResult>;
  takeBack: (checkId: string) => Promise<RuleTakeBack>;
}

/** A link in the text: the blue of the design, not the browser's. */
const linkClass = "text-primary";

/** An ivory sheet. Paper gets the text only. */
const sheetClass =
  "box-border rounded-panel border border-ivory-line bg-ivory px-4 py-5 shadow-glass md:px-12 md:py-10 print:my-4 print:border-0 print:bg-transparent print:p-0 print:shadow-none";

/** A column of sheets with a small gap between them. Paper keeps its own margins. */
const stackClass = "flex flex-col gap-4 print:block";

/** A heading for a screen reader and paper only: on screen each sheet names its place. */
const unseenClass = "sr-only print:not-sr-only";

/**
 * The Textbook of a Profile on ivory sheets, beside the list of its Topics: every Section and Topic,
 * or the one Topic of `topicId`. «см. также» leads to the Entry it names. Each Entry has
 * «Здесь ошибка».
 */
export function TextbookView({
  textbook,
  dictionary,
  serbian,
  profileId,
  topicId,
  checks,
}: {
  textbook: Textbook;
  dictionary?: Dictionary;
  serbian: boolean;
  profileId: string;
  topicId?: string;
  checks: RuleChecks;
}) {
  const [script, setScript] = useSerbianScript();
  const words = useMemo(() => hintWords(dictionary), [dictionary]);
  const { hash, key } = useLocation();

  // A link to a rule shows that rule. The shell puts another page at its start.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
  }, [hash, key]);

  const whole = `/profiles/${profileId}/textbook`;
  const hasTopics = textbook.sections.length > 0;
  const section = textbook.sections.find((s) => s.topics.some((t) => t.id === topicId));
  const topic = section?.topics.find((t) => t.id === topicId);
  /** The address of an Entry: on this page, or on the page of its Topic. */
  const entryPath = (id: string) => {
    const own = textbook.sections
      .flatMap((s) => s.topics)
      .find((t) => t.entries.some((e) => e.id === id));
    const page = topicId === undefined || !own ? whole : `${whole}/${own.id}`;
    return `${page}#${blockDomId(id)}`;
  };
  /** The Serbian script switch, on the first sheet of the page. */
  const toggle = serbian && (
    <div className="print:hidden">
      <ScriptToggle script={script} onChange={setScript} />
    </div>
  );
  /** The top of the sheet of a Topic page: the way back, where the list is hidden, and the switch. */
  const topicPageTop = (
    <>
      <Text className={cn("mb-2 print:hidden", hasTopics && "lg:hidden")}>
        <Link to={whole} className={linkClass}>
          ← Весь учебник
        </Link>
      </Text>
      {toggle}
    </>
  );

  return (
    <TargetLanguageProvider words={words} cyrillic={serbian && script === "cyrillic"}>
      {/* On a phone the list and the sheets are as wide as the top menu. */}
      <div className="flex flex-col gap-4 max-md:-mx-3 lg:flex-row lg:items-start lg:gap-6 print:mx-0 print:block">
        {hasTopics && <Topics sections={textbook.sections} whole={whole} currentId={topicId} />}
        <StudyArticle
          aria-label="Учебник"
          className={cn(stackClass, "min-w-0 max-w-none wrap-break-word lg:flex-1")}
        >
          {topicId !== undefined ? (
            section && topic ? (
              <TopicSheet
                topic={topic}
                sectionTitle={section.title}
                level={1}
                entryPath={entryPath}
                checks={checks}
              >
                {topicPageTop}
              </TopicSheet>
            ) : (
              <Sheet>
                {topicPageTop}
                <Paragraph>Такой темы в учебнике нет. Откройте «Весь учебник».</Paragraph>
              </Sheet>
            )
          ) : (
            <>
              <Text as="h1" variant="title" className={cn(unseenClass, "print:my-2")}>
                Учебник
              </Text>
              {!hasTopics && (
                <Sheet>
                  {toggle}
                  <Paragraph>Здесь появится всё, что вы прошли, после первого материала.</Paragraph>
                </Sheet>
              )}
              {textbook.sections.map((s, i) => (
                <section key={s.key} className={stackClass}>
                  <StudyHeading as="h2" className={unseenClass}>
                    {s.title}
                  </StudyHeading>
                  {s.topics.map((t, j) => (
                    <TopicSheet
                      key={t.id}
                      topic={t}
                      sectionTitle={s.title}
                      level={3}
                      entryPath={entryPath}
                      checks={checks}
                    >
                      {i === 0 && j === 0 && toggle}
                    </TopicSheet>
                  ))}
                </section>
              ))}
            </>
          )}
        </StudyArticle>
      </div>
    </TargetLanguageProvider>
  );
}

/**
 * «Темы учебника»: «Весь учебник», then the Topics by Section, each leads to its page. Beside the
 * sheets on a wide screen, above them on a narrow one, where the page of one Topic leaves it out.
 * Paper has none.
 */
function Topics({
  sections,
  whole,
  currentId,
}: {
  sections: TextbookSection[];
  /** The address of the whole textbook. */
  whole: string;
  currentId?: string;
}) {
  return (
    <nav
      aria-label="Темы учебника"
      className={cn(
        glassClass,
        "box-border rounded-panel p-3 lg:sticky lg:top-24 lg:max-h-below-menu lg:w-59 lg:shrink-0 lg:overflow-y-auto print:hidden",
        currentId !== undefined && "max-lg:hidden",
      )}
    >
      <ul className="m-0 list-none p-0">
        <TopicItem to={whole} chosen={currentId === undefined}>
          Весь учебник
        </TopicItem>
      </ul>
      {sections.map((section) => (
        <Fragment key={section.key}>
          <Text variant="small" className="mt-3 px-3 py-1 font-semibold">
            {section.title}
          </Text>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {section.topics.map((topic) => (
              <TopicItem key={topic.id} to={`${whole}/${topic.id}`} chosen={topic.id === currentId}>
                {topic.title}
              </TopicItem>
            ))}
          </ul>
        </Fragment>
      ))}
    </nav>
  );
}

/** One item of the list of Topics; the chosen one is a capsule. */
function TopicItem({
  to,
  chosen,
  children,
}: {
  to: string;
  chosen: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className={cn("rounded-2xl", chosen && "bg-glass-strong")}>
      <Link
        to={to}
        aria-current={chosen ? "page" : undefined}
        className={cn(
          "block rounded-2xl px-3 py-2 text-sm leading-5 text-foreground no-underline hover:bg-primary/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          chosen && "bg-primary/12 font-semibold text-primary",
        )}
      >
        {children}
      </Link>
    </li>
  );
}

/** A sheet of the page. It takes the full width; its lines of text stay short enough to read. */
function Sheet({ children }: { children: React.ReactNode }) {
  return (
    <section className={sheetClass}>
      <div className="max-w-3xl print:max-w-none">{children}</div>
    </section>
  );
}

/** The heading tag of a level of the page. */
const heading = (level: number) => `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5";

/** One Topic on its sheet: its Section, the title, the number of rules and the Entries. */
function TopicSheet({
  topic,
  sectionTitle,
  level,
  entryPath,
  checks,
  children,
}: {
  topic: TextbookTopic;
  sectionTitle: string;
  /** The heading level of the title: 1 on the page of the Topic, 3 under a Section. */
  level: 1 | 3;
  entryPath: (id: string) => string;
  checks: RuleChecks;
  /** What stands at the top of the sheet. */
  children?: React.ReactNode;
}) {
  return (
    <Sheet>
      {children}
      {/* The whole textbook prints its headings, so paper needs this line on a Topic page only. */}
      <Text variant="muted" className={cn(level === 3 && "print:hidden")}>
        Учебник · {sectionTitle}
      </Text>
      {/* As large as the title of a Digest. */}
      <Text
        as={heading(level)}
        variant="title"
        className="text-3xl leading-12 md:text-4xl md:leading-12 print:break-after-avoid print:text-base print:leading-normal"
      >
        {topic.title}
      </Text>
      <Text variant="muted" className="mb-4 print:hidden">
        {rulesLabel(topic.entries.length)}
      </Text>
      {topic.entries.map((entry) => (
        <Entry
          key={entry.id}
          entry={entry}
          level={level + 1}
          entryPath={entryPath}
          checks={checks}
        />
      ))}
    </Sheet>
  );
}

/**
 * The body of a sheet with a view: its scheme, table, examples and exceptions, then «Почему?».
 * The explanation of the rule and that of each lesson stand apart behind it, so the sheet shows no
 * Russian paragraph. The examples that the rows of a `simple` table or the branches of a fork show
 * are not listed again.
 */
function ViewSheet({
  entry,
  view,
  level,
}: {
  entry: TextbookEntry;
  view: RuleView;
  /** The heading level of the title of the Entry. */
  level: number;
}) {
  const { rule, table, examples, exceptions = [], angles } = entry;
  const shown = new Set([
    ...(view.fork?.branches.map((b) => b.example) ?? []),
    ...(view.kind === "simple"
      ? (view.table?.rows.flat().map((c) => c.segments.map((s) => s.text).join("")) ?? [])
      : []),
  ]);
  return (
    <>
      <div className="print:break-inside-avoid">
        <RuleViewParts view={view} examples={examples} />
        {table && <RuleTable table={table} view="table" />}
        <Examples examples={examples.filter((e) => !shown.has(e.target))} point />
        {exceptions.length > 0 && (
          <>
            <Text as={heading(level + 1)} className="mt-3 mb-0 text-base font-bold">
              Исключения
            </Text>
            <Lines lines={exceptions} />
          </>
        )}
      </div>
      {(rule.length > 0 || angles.length > 0) && (
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button variant="tint" size="sm" className="print:hidden">
              Почему?
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            {rule.map((p, i) => (
              <Paragraph key={i} className="mt-2 mb-0">
                <Target text={p} hints={false} />
              </Paragraph>
            ))}
            {angles.map((a, i) => (
              <div key={i}>
                <Text as={heading(level + 1)} className="mt-3 mb-1 text-base font-bold">
                  {a.heading}
                </Text>
                <Text className="mb-2">
                  <Target text={a.text} hints={false} />
                </Text>
              </div>
            ))}
          </CollapsibleContent>
        </Collapsible>
      )}
    </>
  );
}

/**
 * One Entry and its «см. также». A sheet with a view shows the view first. An old sheet keeps its
 * look: the rule, its table and examples, its Angles under their headings. «Здесь ошибка» stands
 * under both.
 */
function Entry({
  entry,
  level,
  entryPath,
  checks,
}: {
  entry: TextbookEntry;
  /** The heading level of the title. */
  level: number;
  entryPath: (id: string) => string;
  checks: RuleChecks;
}) {
  return (
    <section
      id={blockDomId(entry.id)}
      className="scroll-mt-4 border-t border-ivory-line pt-4 pb-2 print:py-1"
    >
      <Text
        as={heading(level)}
        className="text-lg font-bold text-sheet-heading print:break-after-avoid print:text-sm"
      >
        {entry.title}
      </Text>
      {entry.view ? (
        <ViewSheet entry={entry} view={entry.view} level={level} />
      ) : (
        <>
          {entry.rule.map((p, i) => (
            <Paragraph key={i}>{p}</Paragraph>
          ))}
          {entry.table && <RuleTable table={entry.table} />}
          <Examples examples={entry.examples} />
          {entry.angles.map((a, i) => (
            <div key={i}>
              <Text as={heading(level + 1)} className="mt-3 mb-1 text-base font-bold">
                {a.heading}
              </Text>
              <Text className="mb-2">{a.text}</Text>
            </div>
          ))}
        </>
      )}
      <RuleCheck
        checkId={entry.checkId}
        check={(note) => checks.check(entry.id, note)}
        takeBack={checks.takeBack}
        show={(text) => <Target text={text} hints={false} />}
      />
      {entry.seeAlso.length > 0 && (
        <Paragraph className="text-muted-foreground">
          См. также:{" "}
          {entry.seeAlso.map((s, i) => (
            <Fragment key={s.id}>
              {i > 0 && ", "}
              <Link to={entryPath(s.id)} className={linkClass}>
                {s.title}
              </Link>
            </Fragment>
          ))}
        </Paragraph>
      )}
    </section>
  );
}
