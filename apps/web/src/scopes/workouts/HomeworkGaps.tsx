// «Заполнить» of «Домашка»: a second text with gaps, a hint under each. After the check each gap
// shows its right form, and the reasons of the gaps that were not right stand under the text.
import { Fragment } from "react";
import { Banner } from "@/components/kit/banner.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import type { HomeworkGapText } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { noticeClass } from "./task.tsx";
import type { PartProps } from "./homeworkPart.tsx";

export function HomeworkGaps({
  gaps: { title, pieces, gaps, checked },
  draft,
  language,
  script,
  locked,
  onChange,
  action,
}: PartProps & { gaps: HomeworkGapText }) {
  const write = (gap: number, text: string) =>
    onChange({ gaps: draft.gaps.map((was, i) => (i === gap ? text : was)) });
  const wrong = gaps.filter((g) => !g.right);
  const reasons = [...new Set(wrong.flatMap((g) => g.reason ?? []))];
  const score = `${gaps.length - wrong.length} из ${gaps.length}`;
  return (
    <>
      <Text as="h2" variant="heading">
        {title}
      </Text>
      <Text variant="muted">
        Впишите пропуски: всего {gaps.length}. Под каждым пропуском подсказка: глагол, выбор или
        слово по-русски.
      </Text>
      <div lang={language} className="text-lg leading-14 wrap-break-word whitespace-pre-line">
        {pieces.map((piece, i) => {
          const gap = gaps[i];
          return (
            <Fragment key={`${i}-${piece}`}>
              {script(piece)}
              {gap && (
                <span className="mx-1 inline-flex flex-col items-center align-top">
                  {checked ? (
                    <b className={cn(gap.right ? "text-primary" : "text-changed")}>
                      {script(gap.text!)}
                    </b>
                  ) : (
                    <Input
                      className="w-40 text-center"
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
                  <span className="text-xs leading-4 text-muted-foreground">
                    {script(gap.hint)}
                    {checked && !gap.right && " · не вышло"}
                  </span>
                </span>
              )}
            </Fragment>
          );
        })}
      </div>
      {checked && (
        <Banner tone={wrong.length > 0 ? "wrong" : "right"} className={noticeClass} title={score}>
          {wrong.length > 0
            ? reasons.map((reason) => <div key={reason}>{script(reason)}</div>)
            : "Все правила на месте."}
        </Banner>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">{action}</div>
    </>
  );
}
