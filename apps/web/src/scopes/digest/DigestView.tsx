import { wordGroups } from "@airepetitor/formats/words";
import { useState } from "react";
import type { Digest, DigestBlock } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { ScriptToggle, useSerbianScript } from "@/shared/serbian/script.tsx";
import { EditableText } from "@/components/kit/editable-text.tsx";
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
import { useTopicScroll } from "@/shared/topicScroll.ts";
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
import { Target, TargetLanguageProvider, WordSource } from "@/shared/study/target.tsx";
import { EditTopic, EditWords } from "./DigestEdit.tsx";
import { Marked, markLesson } from "./marker.tsx";

/** A heading on the sheet; it sits on the lines of the grid. */
const headingClass = "m-0 text-2xl leading-12 text-sheet-heading print:mt-0";

/**
 * The heading of a word list. Its lines are closer than those of the grid: one line is 48 px high and
 * two are 72 px, so the words stay on the squares of the sheet.
 */
const wordsHeadingClass =
  "m-0 box-border min-h-12 content-center py-1 text-2xl leading-8 text-sheet-heading print:mt-0 print:min-h-0 print:py-0 print:leading-12";

/** The thin line over the words. */
const lineClass = "border-0 border-t border-border pt-4";

/** The topics of the lesson, on a strip that stays over the sheets. It names the topic on screen. */
function Topics({ blocks, fold }: { blocks: readonly DigestBlock[]; fold: boolean }) {
  const ids = blocks.map((b) => blockDomId(b.id));
  const { onScreen, scrollTo } = useTopicScroll(ids);
  const items = blocks.map((b) => ({
    id: blockDomId(b.id),
    label: b.title,
    current: blockDomId(b.id) === onScreen,
  }));
  return (
    <SpreadBar fold={fold} className="mt-4">
      <Picker items={items} onChoose={scrollTo}>
        <span className="sr-only">Тема: </span>
        {items.find((item) => item.current)?.label}
      </Picker>
    </SpreadBar>
  );
}

/**
 * The top of a lesson: its heading and its topic at the left, what the page offers at the right.
 * Paper leaves out the right part.
 */
export function LessonHead({
  heading,
  title,
  aside,
}: {
  heading: React.ReactNode;
  /** The topic of the lesson; none when the heading says it all. */
  title?: string;
  aside?: React.ReactNode;
}) {
  return (
    <SpreadRow
      left={
        <>
          {heading}
          {title && (
            <Text variant="lead" className="mt-2 wrap-break-word print:text-sm">
              <Target text={title} asWritten />
            </Text>
          )}
        </>
      }
      right={aside && <div className="flex flex-wrap items-center justify-end gap-2">{aside}</div>}
      printsRight={false}
    />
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
            <Target text={rule} />
          </Paragraph>
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * A topic of a lesson with rule views: its view at the left, then at the right its examples with the
 * marker on their point and its explanation behind «Почему?». The examples of a `simple` table are
 * its rows. `check` stands under «Почему?», or under the view when nothing is at the right.
 */
function Rule({ block, check }: { block: DigestBlock; check: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const { view, rules } = block;
  const examples = view?.kind === "simple" && view.table ? [] : block.examples;
  const aside = examples.length > 0 || rules.length > 0;
  return (
    <SpreadRow
      left={
        <>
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

/** A topic of a retelling: its short lines, in one column. */
function RetoldTopic({ block }: { block: DigestBlock }) {
  const { view } = block;
  return (
    <SpreadFull className="max-w-3xl print:max-w-none">
      <div className="print:break-inside-avoid">
        {view && <RuleViewParts view={view} examples={block.examples} />}
        <Examples examples={block.examples} point />
        <Lines lines={view?.lines ?? []} />
      </div>
      <Why rules={block.rules} />
    </SpreadFull>
  );
}

/**
 * The words of the lesson under the topics: the verbs first and the others by topic, or one list
 * «Слова» in a lesson with no groups. On the open notebook they take both sheets.
 */
function LessonWords({
  words,
  retelling,
  onChange,
}: {
  words: Digest["words"];
  retelling: boolean;
  /** The words of a lesson under correction, also while it has none. */
  onChange?: (words: Digest["words"]) => void;
}) {
  const heading = (
    <StudyHeading as="h2" className={wordsHeadingClass}>
      Слова
    </StudyHeading>
  );
  if (onChange)
    return <EditWords words={words} heading={heading} retelling={retelling} onChange={onChange} />;
  if (words.length === 0) return null;
  const groups = wordGroups(words);
  const column = cn("mt-6", retelling && "max-w-3xl print:max-w-none");
  if (groups.length > 0)
    return (
      <SpreadFull className={column}>
        {/* Columns of whole groups: a group does not break between two of them. */}
        <div
          className={cn(!retelling && lineClass, !retelling && "spread:columns-2 spread:gap-24")}
        >
          {groups.map((group) => (
            <section key={group.title} className="break-inside-avoid pb-4">
              <StudyHeading as="h2" className={wordsHeadingClass}>
                {group.title}
              </StudyHeading>
              <Words words={group.words} grouped columns={retelling ? "fill" : "one"} />
            </section>
          ))}
        </div>
      </SpreadFull>
    );
  if (retelling)
    return (
      <section>
        <SpreadFull className={column}>
          {heading}
          <Words words={words} columns="fill" />
        </SpreadFull>
      </section>
    );
  const half = Math.ceil(words.length / 2);
  return (
    <section>
      <SpreadFull className={column}>
        <div className={lineClass}>{heading}</div>
      </SpreadFull>
      <SpreadRow
        className="gap-y-0"
        left={<Words words={words.slice(0, half)} columns="half" />}
        right={words.length > half && <Words words={words.slice(half)} columns="half" />}
      />
    </section>
  );
}

/**
 * The Digest of a Material on the open notebook, with the list of its topics on top. A lesson with
 * rule views shows no Russian paragraph «О чём материал». In an older lesson a yellow marker shows
 * the main phrases. `serbian` adds the Latin/Cyrillic switch.
 *
 * On a wide window the rules stand on the left sheet and their examples on the right one (ADR 0065),
 * under the name of their topic on a marker band across both (ADR 0067). A retelling is one narrow
 * column.
 *
 * Each rule has «Здесь ошибка», a retelling has none. A tap on a word of the studied language
 * opens its translation.
 *
 * With `onEdit` the lesson is under its Tutor's correction: each of its texts changes where it
 * stands (DigestEdit.tsx), and it has no «Здесь ошибка», no translations and no switch of letters.
 */
export function DigestView({
  digest,
  lesson,
  heading,
  title,
  aside,
  notices,
  serbian,
  actions,
  checks,
  onEdit,
  children,
  doodles,
}: {
  digest: Digest;
  /** The lesson of the words that the Learner taps; none where no word opens its translation. */
  lesson?: { profileId: string; materialId: string };
  /** The heading of the page, «Урок N». */
  heading: React.ReactNode;
  /** The topic of the lesson; none when the heading says it all. */
  title?: string;
  /** What the page offers beside its heading; paper leaves it out. */
  aside?: React.ReactNode;
  /** What the person must know before the lesson; paper leaves it out. */
  notices?: React.ReactNode;
  serbian: boolean;
  /** Buttons at the end of the lesson; paper leaves them out. */
  actions?: React.ReactNode;
  /**
   * The actions of «Здесь ошибка». A lesson that takes no change, e.g. a closed or a read-only one,
   * has none: then it shows no «Здесь ошибка» and no «В словарь».
   */
  checks?: RuleChecks;
  /** Takes each change of the Tutor's correction. */
  onEdit?: (digest: Digest) => void;
  /** What stands under the lesson, on the same sheets; paper leaves it out. */
  children?: React.ReactNode;
  /** The doodles of the sheets: a direct part of them, so they take the whole sheet. */
  doodles?: React.ReactNode;
}) {
  const [script, setScript] = useSerbianScript();
  // A correction changes the stored letters.
  const switches = serbian && !onEdit;
  const marked = markLesson(digest);
  const views = digest.blocks.some((b) => b.view);
  const retelling = digest.blocks.some((b) => b.view?.kind === "lines");

  return (
    <TargetLanguageProvider
      cyrillic={switches && script === "cyrillic"}
      profileId={onEdit ? undefined : lesson?.profileId}
      canAdd={checks !== undefined}
    >
      <WordSource materialId={lesson?.materialId} topic={title}>
        <Spread fold={!retelling}>
          <StudyArticle aria-label="Конспект" className="max-w-none leading-6 wrap-break-word">
            {/* Tables and words follow the width of the sheets. */}
            <div className="@container/sheet">
              <LessonHead
                heading={heading}
                title={title}
                aside={
                  (switches || aside) && (
                    <>
                      {switches && <ScriptToggle script={script} onChange={setScript} />}
                      {aside}
                    </>
                  )
                }
              />
              {notices && (
                <SpreadFull className="flex flex-col gap-2 pt-4 print:hidden">{notices}</SpreadFull>
              )}
              {!views && digest.about && (
                <SpreadRow
                  className="pt-6"
                  left={
                    <Paragraph className="my-0">
                      {onEdit ? (
                        <EditableText
                          className="grid"
                          value={digest.about}
                          label="О чём урок"
                          onChange={(about) => onEdit({ ...digest, about })}
                        />
                      ) : (
                        <Marked pieces={marked.about} />
                      )}
                    </Paragraph>
                  }
                />
              )}
              {digest.blocks.length > 0 && <Topics blocks={digest.blocks} fold={!retelling} />}

              {digest.blocks.map((block, b) => {
                const change = (next: DigestBlock) =>
                  onEdit?.({
                    ...digest,
                    blocks: digest.blocks.map((old, i) => (i === b ? next : old)),
                  });
                const check = checks && !onEdit && (
                  <RuleCheck
                    checkId={digest.openFixes?.[block.id]}
                    check={(note) => checks.check(block.id, note)}
                    takeBack={checks.takeBack}
                    show={(text) => <Target text={text} />}
                  />
                );
                return (
                  <WordSource key={block.id} topic={block.title}>
                    <section
                      id={blockDomId(block.id)}
                      className={cn("mt-4 scroll-mt-16", !retelling && "print:break-inside-avoid")}
                    >
                      <SpreadTitle fold={!retelling}>
                        <StudyHeading as="h2" className={headingClass}>
                          {onEdit ? (
                            <EditableText
                              className="grid"
                              value={block.title}
                              label="Тема"
                              onChange={(text) => change({ ...block, title: text })}
                            />
                          ) : (
                            <Target text={block.title} asWritten />
                          )}
                        </StudyHeading>
                      </SpreadTitle>
                      {onEdit ? (
                        <EditTopic
                          block={block}
                          views={views}
                          retelling={retelling}
                          onChange={change}
                        />
                      ) : retelling ? (
                        <RetoldTopic block={block} />
                      ) : views ? (
                        <Rule block={block} check={check} />
                      ) : (
                        <SpreadRow
                          left={
                            <>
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
                          printsRight={block.examples.length > 0}
                        />
                      )}
                    </section>
                  </WordSource>
                );
              })}

              <LessonWords
                words={digest.words}
                retelling={retelling}
                onChange={onEdit && ((words) => onEdit({ ...digest, words }))}
              />

              {actions && (
                <SpreadFull className="flex flex-wrap gap-2 pt-6 print:hidden">
                  {actions}
                </SpreadFull>
              )}
            </div>
          </StudyArticle>
          {children && <SpreadFull className="pt-6 print:hidden">{children}</SpreadFull>}
          {doodles}
        </Spread>
      </WordSource>
    </TargetLanguageProvider>
  );
}
