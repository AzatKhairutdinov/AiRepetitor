// «Написать» of «Домашка»: a text of the Learner's own on a topic. After the check it is in its right
// form, each changed place with a number. «Что исправлено» says for each number what was, what is
// right and why: on the left sheet, and under the letter where the window shows one sheet.
import { Banner } from "@/components/kit/banner.tsx";
import { FixNumber } from "@/components/kit/drawn.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { counted } from "@/shared/labels.ts";
import type { HomeworkWriting } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Fixes, type PartProps, Sheets } from "./homeworkPart.tsx";
import { noticeClass, quietClass } from "./task.tsx";

/** «96 слов». */
export const wordsLabel = (text: string) =>
  counted(text.split(/\s+/).filter(Boolean).length, "слово", "слова", "слов");

export function HomeworkWrite({
  write,
  draft,
  language,
  inLanguage,
  script,
  locked,
  onChange,
  action,
  head,
  foot,
  editing,
  onEdit,
}: PartProps & {
  write: HomeworkWriting;
  /** «по-испански». */
  inLanguage: string;
  /** The Learner writes the text: before its check, and after «Изменить текст». */
  editing: boolean;
  /** «Изменить текст», absent when no check is left or the homework is for reading only. */
  onEdit?: () => void;
}) {
  const result = editing ? [] : (write.result ?? []);
  const own = editing ? draft.text : result.map((part) => part.text).join("");
  // A text checked before each fix had its reason has tips and no numbers.
  // A mistake that was made again is on the line of its first place, with all its numbers.
  const fixes = result.flatMap(({ number, sameAs, was, now, text, reason }) => {
    if (number === undefined || sameAs !== undefined) return [];
    const again = result.filter((part) => part.sameAs === number).map((part) => part.number);
    return [{ number: [number, ...again].join(", "), was, now: now ?? text, reason }];
  });
  const changed = result.some((part) => part.changed);
  const fixList = fixes.length > 0 && (
    <>
      <Text as="h2" variant="heading">
        Что исправлено
      </Text>
      <Fixes fixes={fixes} language={language} script={script} />
    </>
  );
  return (
    <Sheets
      left={
        <>
          {head}
          <Text as="h2" variant="heading">
            {script(write.topic)}
          </Text>
          <Text variant="muted">
            80–120 слов {inLanguage}. Пишите просто, как сказали бы вслух.
          </Text>
          <ul className="m-0 flex list-disc flex-col gap-1 pl-4">
            {write.points.map((point) => (
              <li key={point}>{script(point)}</li>
            ))}
          </ul>
          {fixList && <div className="flex flex-col gap-2 max-spread:hidden">{fixList}</div>}
        </>
      }
      right={
        <>
          <Text as="h2" variant="heading">
            Ваше письмо
          </Text>
          {editing ? (
            <Textarea
              lang={language}
              aria-label="Ваше письмо"
              rows={12}
              // Its width then holds its padding, so it keeps to its sheet.
              className="box-border text-lg"
              disabled={locked}
              value={draft.text}
              onChange={(e) => onChange({ text: e.target.value })}
            />
          ) : (
            <>
              {write.tips && changed && <Text>Чуть точнее:</Text>}
              {result.length > 0 && (
                <div
                  lang={language}
                  className="text-lg leading-9 wrap-break-word whitespace-pre-wrap"
                >
                  {result.map((part, i) => (
                    <span
                      key={`${i}-${part.text}`}
                      className={cn(part.changed && "font-bold text-changed")}
                    >
                      {script(part.text)}
                      {part.number !== undefined && <FixNumber>{part.number}</FixNumber>}
                    </span>
                  ))}
                </div>
              )}
              {write.reason && <Banner tone="hint" className={noticeClass} title={write.reason} />}
              {write.tips && (
                <Banner tone="hint" className={noticeClass} title="Советы">
                  {write.tips.map((tip) => (
                    <div key={tip}>{script(tip)}</div>
                  ))}
                </Banner>
              )}
              {!write.tips && !write.reason && !changed && <Text>Все правила на месте.</Text>}
              {fixList && <div className="flex flex-col gap-2 spread:hidden">{fixList}</div>}
            </>
          )}
          <Text variant="muted">{wordsLabel(own)}</Text>
          {!editing && onEdit && (
            <Button type="button" variant="link" size="lg" className={quietClass} onClick={onEdit}>
              Изменить текст
            </Button>
          )}
          {action}
          {foot}
        </>
      }
    />
  );
}
