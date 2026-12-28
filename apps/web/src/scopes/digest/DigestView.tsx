import { wordGroups } from "@airepetitor/formats/words";
import { useState } from "react";
import type { Digest, DigestBlock } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { ScriptToggle, useSerbianScript } from "@/shared/serbian/script.tsx";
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
import type { RuleChecks } from "@/shared/ruleChecks.ts";
import {
  Examples,
  Lines,
  Paragraph,
  RuleTable,
  RuleViewParts,
  StudyArticle,
  StudyHeading,
  Words,
  blockDomId,
} from "@/shared/study/parts.tsx";
import { Target, TargetLanguageProvider } from "@/shared/study/target.tsx";
import { Marked, markLesson } from "./marker.tsx";

/** A heading on the sheet; it sits on the lines of the grid. */
const headingClass = "mt-6 mb-0 text-2xl leading-12 text-sheet-heading";

/** «Содержание»: glass beside the sheet, above it on a narrow screen. The chosen part is a capsule. */
function Contents({ items }: { items: readonly { id: string; title: string }[] }) {
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <nav
      aria-label="Содержание"
      className={cn(
        glassClass,
        "box-border rounded-panel p-3 lg:sticky lg:top-24 lg:max-h-below-menu lg:w-60 lg:shrink-0 lg:overflow-y-auto print:hidden",
      )}
    >
      <Text variant="subheading" className="mb-2 px-3">
        Содержание
      </Text>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {items.map((item) => (
          // Blue text on glass needs the strong layer behind it.
          <li key={item.id} className={cn("rounded-2xl", chosen === item.id && "bg-glass-strong")}>
            <a
              className={cn(
                "block rounded-2xl px-3 py-2 text-sm leading-5 text-foreground no-underline hover:bg-primary/12 focus-visible:outline-2 focus-visible:outline-ring",
                chosen === item.id && "bg-primary/12 font-semibold text-primary",
              )}
              href={`#${item.id}`}
              aria-current={chosen === item.id ? "location" : undefined}
              onClick={(e) => {
                e.preventDefault();
                setChosen(item.id);
                document.getElementById(item.id)?.scrollIntoView({ behavior: "smooth" });
              }}
            >
              {item.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * A topic in two columns: what to learn at the left, its examples at the right. The right part
 * stands under the left one on a narrow sheet, and also beside a table that needs the whole width.
 * With nothing at the right, the left part takes the whole width.
 *
 * The two widths and the gap make 42rem, the sheet width from which `RuleTable` keeps words whole.
 * With less, a narrow column would squeeze a wide table.
 */
function Columns({
  left,
  right,
  printsRight = true,
}: {
  left: React.ReactNode;
  right?: React.ReactNode;
  /** `false` when paper shows nothing of the right part, so the left one takes its width. */
  printsRight?: boolean;
}) {
  return (
    // The first lines of the two parts stand level: the first example beside the heading.
    <div className="flex flex-wrap items-baseline gap-x-8">
      <div className="max-w-full flex-1 basis-82">{left}</div>
      {right && (
        <div className={cn("max-w-full flex-1 basis-78", !printsRight && "print:hidden")}>
          {right}
        </div>
      )}
    </div>
  );
}

/** The explanation of a rule, behind «Почему?». */
function Why({
  rules,
  open,
  onOpenChange,
}: {
  rules: readonly string[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  if (rules.length === 0) return null;
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger asChild>
        <Button variant="tint" size="sm" className="print:hidden">
          Почему?
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        {rules.map((rule, r) => (
          <Paragraph key={r} className="mt-2 mb-0">
            <Target text={rule} hints={false} />
          </Paragraph>
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * A topic of a lesson with rule views: its heading and view, then its examples with the marker on
 * their point and its explanation behind «Почему?». The examples of a `simple` table are its rows.
 * `check` stands under «Почему?», or under the view when nothing is at the right.
 */
function Rule({
  block,
  heading,
  check,
}: {
  block: DigestBlock;
  heading: React.ReactNode;
  check: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { view, rules } = block;
  const examples = view?.kind === "simple" && view.table ? [] : block.examples;
  const aside = examples.length > 0 || rules.length > 0;
  return (
    <Columns
      left={
        <>
          {heading}
          {view && <RuleViewParts view={view} examples={block.examples} beside={examples} />}
          {!aside && check}
        </>
      }
      right={
        aside && (
          <>
            <Examples examples={examples} point stacked />
            <Why rules={rules} open={open} onOpenChange={setOpen} />
            {check}
          </>
        )
      }
      printsRight={examples.length > 0 || open}
    />
  );
}

/** A topic of a retelling: its short lines under the heading, in one column. */
function RetoldTopic({ block, heading }: { block: DigestBlock; heading: React.ReactNode }) {
  const { view } = block;
  return (
    <>
      {heading}
      <div className="print:break-inside-avoid">
        {view && <RuleViewParts view={view} examples={block.examples} />}
        <Examples examples={block.examples} point />
        <Lines lines={view?.lines ?? []} />
      </div>
      <Why rules={block.rules} />
    </>
  );
}

/**
 * The Digest of a Material as a squared notebook page with its «Содержание». A lesson with rule
 * views shows no Russian paragraph «О чём материал». In an older lesson a yellow marker shows the
 * main phrases. Words show their translation: the verbs first and the others by topic, or one list
 * «Слова» in a lesson with no groups. `serbian` adds the Latin/Cyrillic switch.
 *
 * On a wide sheet each topic has two columns and the words have three, with a thin line between the
 * topics (ADR 0063). A retelling is one narrow column.
 *
 * Each rule has «Здесь ошибка», a retelling has none.
 */
export function DigestView({
  digest,
  title,
  language,
  serbian,
  actions,
  checks,
}: {
  digest: Digest;
  /** The Material's name, the title of the page. */
  title: string;
  /** The name of the Profile's language, in the line above the title. */
  language: string;
  serbian: boolean;
  /** Buttons at the end of the page; paper leaves them out. */
  actions?: React.ReactNode;
  checks: RuleChecks;
}) {
  const [script, setScript] = useSerbianScript();
  const marked = markLesson(digest);
  const views = digest.blocks.some((b) => b.view);
  const retelling = digest.blocks.some((b) => b.view?.kind === "lines");
  // The thin line over each topic after the first and over the words.
  const lineClass = retelling ? undefined : "mt-4 border-t border-border";
  const groups = wordGroups(digest.words);
  const contents = digest.blocks.map((b) => ({ id: blockDomId(b.id), title: b.title }));

  return (
    <TargetLanguageProvider words={digest.words} cyrillic={serbian && script === "cyrillic"}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-6 print:block">
        <Contents items={contents} />
        <StudyArticle
          aria-label="Конспект"
          className="sheet-grid box-border min-w-0 max-w-none rounded-panel py-6 pr-4 pl-10 leading-6 wrap-break-word shadow-glass md:py-12 md:pr-12 md:pl-24 lg:flex-1 print:rounded-none print:p-0 print:shadow-none"
        >
          {/* The columns follow the width of the sheet. A retelling keeps its lines short. */}
          <div className={retelling ? "max-w-3xl print:max-w-none" : "@container/sheet"}>
            {serbian && (
              <div className="print:hidden">
                <ScriptToggle script={script} onChange={setScript} />
              </div>
            )}
            <Text variant="muted">Конспект · {language}</Text>
            <Text
              as="h1"
              variant="title"
              className="mb-6 text-3xl leading-12 md:text-4xl md:leading-12 print:mb-[0.4em] print:text-[15pt]"
            >
              {title}
            </Text>
            {!views && digest.about && (
              <Paragraph className="my-0 mb-6">
                <Marked pieces={marked.about} />
              </Paragraph>
            )}

            {digest.blocks.map((block, b) => {
              const heading = (
                <StudyHeading as="h2" className={headingClass}>
                  {block.title}
                </StudyHeading>
              );
              const check = (
                <RuleCheck
                  checkId={digest.openFixes?.[block.id]}
                  check={(note) => checks.check(block.id, note)}
                  takeBack={checks.takeBack}
                  show={(text) => <Target text={text} hints={false} />}
                />
              );
              return (
                <section
                  key={block.id}
                  id={blockDomId(block.id)}
                  className={cn(!retelling && "print:break-inside-avoid", b > 0 && lineClass)}
                >
                  {retelling ? (
                    <RetoldTopic block={block} heading={heading} />
                  ) : views ? (
                    <Rule block={block} heading={heading} check={check} />
                  ) : (
                    <Columns
                      left={
                        <>
                          {heading}
                          {marked.rules[b]!.map((pieces, r) => (
                            <Paragraph key={r} className="my-0 mb-6">
                              <Marked pieces={pieces} />
                            </Paragraph>
                          ))}
                          {/* A plain ground, so the grid does not cross the table. */}
                          {block.table && (
                            <RuleTable table={block.table} inColumn className="bg-sheet" />
                          )}
                          {block.examples.length === 0 && check}
                        </>
                      }
                      right={
                        block.examples.length > 0 && (
                          <>
                            <Examples examples={block.examples} stacked />
                            {check}
                          </>
                        )
                      }
                    />
                  )}
                </section>
              );
            })}

            {groups.length > 0 && (
              // Columns of whole groups: a group does not break between two of them.
              <div
                className={cn(
                  lineClass,
                  !retelling && "gap-x-8 @md/sheet:columns-2 @2xl/sheet:columns-3",
                )}
              >
                {groups.map((group) => (
                  <section key={group.title} className={cn(!retelling && "break-inside-avoid")}>
                    <StudyHeading
                      as="h2"
                      // Padding, not margin: a margin is lost at the top of the next column.
                      className={cn(headingClass, !retelling && "mt-0 pt-6 print:mt-0 print:pt-3")}
                    >
                      {group.title}
                    </StudyHeading>
                    <Words words={group.words} grouped columns={retelling ? "fill" : "one"} />
                  </section>
                ))}
              </div>
            )}

            {groups.length === 0 && digest.words.length > 0 && (
              <section className={cn(lineClass)}>
                <StudyHeading as="h2" className={headingClass}>
                  Слова
                </StudyHeading>
                <Words words={digest.words} columns={retelling ? "fill" : "three"} />
              </section>
            )}

            {actions && <div className="mt-6 flex flex-wrap gap-3 print:hidden">{actions}</div>}
          </div>
        </StudyArticle>
      </div>
    </TargetLanguageProvider>
  );
}
