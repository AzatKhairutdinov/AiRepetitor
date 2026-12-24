import { wordGroups } from "@airepetitor/formats/words";
import { useState } from "react";
import type { Digest, DigestBlock } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { ScriptToggle, useSerbianScript } from "@/shared/serbian/script.tsx";
import { glassClass } from "@/components/kit/glass.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import {
  Examples,
  Lines,
  Mistakes,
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

const MISTAKES_ID = blockDomId("mistakes");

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
 * A rule of a lesson with rule views: its view, its examples with the marker on their point, and
 * its explanation behind «Почему?». The examples of a `simple` table are its rows, and those in the
 * branches of a fork are not listed again. A block of a retelling has its short lines only.
 */
function Rule({ block }: { block: DigestBlock }) {
  const { view } = block;
  const inView = new Set(view?.fork?.branches.map((b) => b.example));
  const examples =
    view?.kind === "simple" && view.table
      ? []
      : block.examples.filter((e) => !inView.has(e.target));
  return (
    <>
      <div className="print:break-inside-avoid">
        {view && <RuleViewParts view={view} examples={block.examples} />}
        <Examples examples={examples} point />
        <Lines lines={view?.lines ?? []} />
      </div>
      {block.rules.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button variant="tint" size="sm" className="print:hidden">
              Почему?
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            {block.rules.map((rule, r) => (
              <Paragraph key={r} className="mt-2 mb-0">
                <Target text={rule} hints={false} />
              </Paragraph>
            ))}
          </CollapsibleContent>
        </Collapsible>
      )}
    </>
  );
}

/**
 * The Digest of a Material as a squared notebook page with its «Содержание». A lesson with rule
 * views shows no Russian paragraph: no «О чём материал», no notes of mistakes. In an older lesson
 * a yellow marker shows the main phrases. Words show their translation: the verbs first and the
 * others by topic, or one list «Слова» in a lesson with no groups. `serbian` adds the
 * Latin/Cyrillic switch.
 */
export function DigestView({
  digest,
  title,
  language,
  serbian,
  actions,
}: {
  digest: Digest;
  /** The Material's name, the title of the page. */
  title: string;
  /** The name of the Profile's language, in the line above the title. */
  language: string;
  serbian: boolean;
  /** Buttons at the end of the page; paper leaves them out. */
  actions?: React.ReactNode;
}) {
  const [script, setScript] = useSerbianScript();
  const marked = markLesson(digest);
  const views = digest.blocks.some((b) => b.view);
  const mistakes = views
    ? digest.mistakes.map(({ wrong, right }) => ({ wrong, right }))
    : digest.mistakes;
  const groups = wordGroups(digest.words);
  const contents = digest.blocks.map((b) => ({ id: blockDomId(b.id), title: b.title }));
  if (digest.mistakes.length > 0) contents.push({ id: MISTAKES_ID, title: "Частые ошибки" });

  return (
    <TargetLanguageProvider words={digest.words} cyrillic={serbian && script === "cyrillic"}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-6 print:block">
        <Contents items={contents} />
        <StudyArticle
          aria-label="Конспект"
          className="sheet-grid box-border min-w-0 max-w-none rounded-panel py-6 pr-4 pl-10 leading-6 wrap-break-word shadow-glass md:py-12 md:pr-12 md:pl-24 lg:flex-1 print:rounded-none print:p-0 print:shadow-none"
        >
          {/* The sheet takes the full width; its lines of text stay short enough to read. */}
          <div className="max-w-3xl print:max-w-none">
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
            {!views && (
              <Paragraph className="my-0 mb-6">
                <Marked pieces={marked.about} />
              </Paragraph>
            )}

            {digest.blocks.map((block, b) => (
              <section key={block.id} id={blockDomId(block.id)}>
                <StudyHeading as="h2" className={headingClass}>
                  {block.title}
                </StudyHeading>
                {views ? (
                  <Rule block={block} />
                ) : (
                  <>
                    {marked.rules[b]!.map((pieces, r) => (
                      <Paragraph key={r} className="my-0 mb-6">
                        <Marked pieces={pieces} />
                      </Paragraph>
                    ))}
                    {/* A plain ground, so the grid does not cross the table. */}
                    {block.table && <RuleTable table={block.table} className="bg-sheet" />}
                    <Examples examples={block.examples} />
                  </>
                )}
              </section>
            ))}

            {digest.mistakes.length > 0 && (
              <section id={MISTAKES_ID}>
                <StudyHeading as="h2" className={headingClass}>
                  Частые ошибки
                </StudyHeading>
                <Mistakes mistakes={mistakes} />
              </section>
            )}

            {groups.map((group) => (
              <section key={group.title}>
                <StudyHeading as="h2" className={headingClass}>
                  {group.title}
                </StudyHeading>
                <Words words={group.words} grouped />
              </section>
            ))}

            {groups.length === 0 && digest.words.length > 0 && (
              <section>
                <StudyHeading as="h2" className={headingClass}>
                  Слова
                </StudyHeading>
                <Words words={digest.words} />
              </section>
            )}

            {actions && <div className="mt-6 flex flex-wrap gap-3 print:hidden">{actions}</div>}
          </div>
        </StudyArticle>
      </div>
    </TargetLanguageProvider>
  );
}
