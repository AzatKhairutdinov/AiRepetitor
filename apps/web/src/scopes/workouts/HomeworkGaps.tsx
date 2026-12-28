// «Заполнить» of «Домашка»: a second text with gaps, a hint under each. The text runs over the two
// sheets. After the check each gap shows its right form, and a wrong one has a number. Under the text
// stand the answer of the Learner there, struck through, the right form and the reason.
import { Fragment } from "react";
import { FixNumber } from "@/components/kit/drawn.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import type { HomeworkGapText } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Fixes, type PartProps, Sheets } from "./homeworkPart.tsx";

/** The end of a sentence inside a piece of the text. */
const SENTENCE_END = /[.!?…]["»”]?\s+/u;

/**
 * The text of each sheet: its pieces and the gap after its first piece. The second sheet starts after
 * the sentence end that is nearest to the middle gap. With no such end the text stays on one.
 */
export function textSheets(pieces: readonly string[]) {
  const middle = (pieces.length - 1) / 2;
  // A piece with a gap on both sides.
  const places = pieces
    .map((_, i) => i)
    .slice(1, -1)
    .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
  for (const i of places) {
    const end = SENTENCE_END.exec(pieces[i]!);
    if (!end) continue;
    const cut = end.index + end[0].length;
    return [
      { first: 0, pieces: [...pieces.slice(0, i), pieces[i]!.slice(0, cut).trimEnd()] },
      { first: i, pieces: [pieces[i]!.slice(cut), ...pieces.slice(i + 1)] },
    ] as const;
  }
  return [{ first: 0, pieces }] as const;
}

export function HomeworkGaps({
  gaps: { title, pieces, gaps, checked },
  draft,
  language,
  script,
  locked,
  onChange,
  action,
  head,
  foot,
}: PartProps & { gaps: HomeworkGapText }) {
  const write = (gap: number, text: string) =>
    onChange({ gaps: draft.gaps.map((was, i) => (i === gap ? text : was)) });
  // The wrong gaps in their order: the place of a gap here is its number.
  const wrong = checked ? gaps.filter((g) => !g.right) : [];
  const [first, second] = textSheets(pieces).map((sheet) => (
    <div
      key={sheet.first}
      lang={language}
      className="text-lg leading-16 wrap-break-word whitespace-pre-line"
    >
      {sheet.pieces.map((piece, n) => {
        const i = sheet.first + n;
        // The last piece of a sheet has no gap after it.
        const gap = n < sheet.pieces.length - 1 ? gaps[i] : undefined;
        return (
          <Fragment key={`${i}-${piece}`}>
            {script(piece)}
            {gap && (
              <span className="mx-1 inline-flex flex-col items-center align-top">
                {checked ? (
                  <span>
                    <b className={cn(gap.right ? "text-primary" : "text-destructive")}>
                      {script(gap.text!)}
                    </b>
                    {!gap.right && <FixNumber>{wrong.indexOf(gap) + 1}</FixNumber>}
                  </span>
                ) : (
                  <Input
                    className="w-32 text-center"
                    aria-label={`Пропуск ${i + 1}: ${gap.hint}`}
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    disabled={locked}
                    value={draft.gaps[i]}
                    onChange={(e) => write(i, e.target.value)}
                  />
                )}
                <span lang="ru" className="text-xs leading-4 text-muted-foreground">
                  {script(gap.hint)}
                </span>
              </span>
            )}
          </Fragment>
        );
      })}
    </div>
  ));
  return (
    <Sheets
      left={
        <>
          {head}
          <Text as="h2" variant="heading">
            {title}
          </Text>
          <Text variant="muted">
            Впишите пропуски: всего {gaps.length}. Под каждым пропуском подсказка: глагол, выбор или
            слово по-русски.
          </Text>
          {first}
        </>
      }
      right={
        <>
          {second}
          {checked && (
            <>
              <Text variant="heading">{`Верно ${gaps.length - wrong.length} из ${gaps.length}`}</Text>
              {wrong.length > 0 ? (
                <Fixes
                  language={language}
                  script={script}
                  fixes={wrong.map(({ wrong: was, text, reason }, i) => ({
                    number: i + 1,
                    was,
                    now: text!,
                    reason,
                  }))}
                />
              ) : (
                <Text>Все правила на месте.</Text>
              )}
            </>
          )}
          {action}
          {foot}
        </>
      }
    />
  );
}
