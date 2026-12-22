import { Fragment, useEffect, useMemo } from "react";
import { Link, useLocation, useNavigationType } from "react-router";
import type {
  DigestWord,
  Textbook,
  TextbookEntry,
  TextbookSection,
  TextbookTopic,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { glassClass } from "@/components/kit/glass.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { rulesLabel } from "@/shared/labels.ts";
import { ScriptToggle, useSerbianScript } from "@/shared/serbian/script.tsx";
import {
  Examples,
  Paragraph,
  RuleTable,
  StudyArticle,
  StudyHeading,
  blockDomId,
} from "@/shared/study/parts.tsx";
import { TargetLanguageProvider } from "@/shared/study/target.tsx";

/**
 * Words with hints: the Entries of «Лексика по темам», each example a word or phrase with its
 * translation. A word that is not there gets no hint.
 */
function vocabulary(textbook: Textbook): DigestWord[] {
  return textbook.sections
    .filter((s) => s.key === "vocabulary")
    .flatMap((s) => s.topics.flatMap((t) => t.entries.flatMap((e) => e.examples)))
    .map((x) => ({ word: x.target, translation: x.translation }));
}

/** A link in the text: the blue of the design, not the browser's. */
const linkClass = "text-primary";

/** The ivory sheet of one Topic. Paper gets the text only. */
const sheetClass =
  "my-4 box-border rounded-panel border border-ivory-line bg-ivory px-4 py-5 shadow-glass md:px-12 md:py-10 print:border-0 print:bg-transparent print:p-0 print:shadow-none";

/**
 * The Textbook of a Profile on ivory sheets, beside the list of its Topics: every Section and Topic,
 * or the one Topic of `topicId`. «см. также» leads to the Entry it names.
 */
export function TextbookView({
  textbook,
  serbian,
  profileId,
  topicId,
}: {
  textbook: Textbook;
  serbian: boolean;
  profileId: string;
  topicId?: string;
}) {
  const [script, setScript] = useSerbianScript();
  const words = useMemo(() => vocabulary(textbook), [textbook]);
  const { hash, key } = useLocation();
  const navigationType = useNavigationType();

  // A link to a rule shows that rule. Another page starts at its top; «Назад» keeps the place.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
    else if (navigationType !== "POP") window.scrollTo(0, 0);
  }, [hash, key, navigationType]);

  const whole = `/profiles/${profileId}/textbook`;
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

  return (
    <TargetLanguageProvider words={words} cyrillic={serbian && script === "cyrillic"}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-6 print:block">
        {textbook.sections.length > 0 && (
          <Topics sections={textbook.sections} whole={whole} currentId={topicId} />
        )}
        <StudyArticle aria-label="Учебник" className="min-w-0 wrap-break-word lg:flex-1">
          {serbian && (
            <div className="print:hidden">
              <ScriptToggle script={script} onChange={setScript} />
            </div>
          )}
          {topicId !== undefined ? (
            <>
              <Text className="my-2 print:hidden">
                <Link to={whole} className={linkClass}>
                  ← Весь учебник
                </Link>
              </Text>
              {section && topic ? (
                <>
                  <Text variant="muted">Учебник · {section.title}</Text>
                  <TopicSheet topic={topic} level={1} entryPath={entryPath} />
                </>
              ) : (
                <Paragraph>Такой темы в учебнике нет. Откройте «Весь учебник».</Paragraph>
              )}
            </>
          ) : (
            <>
              <Text as="h1" variant="title" className="my-2">
                Учебник
              </Text>
              {textbook.sections.length === 0 && (
                <Paragraph>Здесь появится всё, что вы прошли, после первого материала.</Paragraph>
              )}
              {textbook.sections.map((s) => (
                <section key={s.key}>
                  <StudyHeading as="h2">{s.title}</StudyHeading>
                  {s.topics.map((t) => (
                    <TopicSheet key={t.id} topic={t} level={3} entryPath={entryPath} />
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
 * «Темы учебника»: the Topics by Section, each leads to its page. Beside the sheets on a wide screen,
 * above them on a narrow one, where the page of one Topic leaves it out. Paper has none.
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
      <Text variant="muted" className="px-3 py-1">
        Темы учебника
      </Text>
      {sections.map((section) => (
        <Fragment key={section.key}>
          <Text variant="small" className="mt-3 px-3 py-1 font-semibold">
            {section.title}
          </Text>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {section.topics.map((topic) => {
              const chosen = topic.id === currentId;
              return (
                <li key={topic.id} className={cn("rounded-2xl", chosen && "bg-glass-strong")}>
                  <Link
                    to={`${whole}/${topic.id}`}
                    aria-current={chosen ? "page" : undefined}
                    className={cn(
                      "block rounded-2xl px-3 py-2 text-sm leading-5 text-foreground no-underline hover:bg-primary/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      chosen && "bg-primary/12 font-semibold text-primary",
                    )}
                  >
                    {topic.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Fragment>
      ))}
    </nav>
  );
}

/** The heading tag of a level of the page. */
const heading = (level: number) => `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5";

/** One Topic on its sheet: the title, the number of rules and the Entries. */
function TopicSheet({
  topic,
  level,
  entryPath,
}: {
  topic: TextbookTopic;
  /** The heading level of the title: 1 on the page of the Topic, 3 under a Section. */
  level: 1 | 3;
  entryPath: (id: string) => string;
}) {
  return (
    <section className={sheetClass}>
      <Text
        as={heading(level)}
        variant={level === 1 ? "title" : "heading"}
        className={cn("print:break-after-avoid print:text-base", level === 1 && "text-3xl")}
      >
        {topic.title}
      </Text>
      <Text variant="muted" className="mb-4 print:hidden">
        {rulesLabel(topic.entries.length)}
      </Text>
      {topic.entries.map((entry) => (
        <Entry key={entry.id} entry={entry} level={level + 1} entryPath={entryPath} />
      ))}
    </section>
  );
}

/** One Entry: the rule, its table and examples, its Angles under their headings, «см. также». */
function Entry({
  entry,
  level,
  entryPath,
}: {
  entry: TextbookEntry;
  /** The heading level of the title. */
  level: number;
  entryPath: (id: string) => string;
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
