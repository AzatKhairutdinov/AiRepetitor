// «Написать» of «Домашка»: a text of the Learner's own on a topic. After the check it is in its
// right form, the changed places marked, with 2 or 3 tips and no list of mistakes.
import { Banner } from "@/components/kit/banner.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { counted } from "@/shared/labels.ts";
import type { HomeworkWriting } from "../../../../../libs/contract/src/client/api.schemas.ts";
import type { PartProps } from "./homeworkPart.tsx";
import { noticeClass } from "./task.tsx";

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
  const result = write.result ?? [];
  const own = editing ? draft.text : result.map((part) => part.text).join("");
  return (
    <>
      <Text as="h2" variant="heading">
        {script(write.topic)}
      </Text>
      <Text variant="muted">
        80–120 слов {inLanguage}. Пишите просто, как сказали бы вслух.
      </Text>
      <ul className="m-0 flex list-disc flex-col gap-1 pl-5">
        {write.points.map((point) => (
          <li key={point}>{script(point)}</li>
        ))}
      </ul>
      {editing ? (
        <Textarea
          lang={language}
          aria-label="Ваше письмо"
          rows={9}
          className="text-lg"
          disabled={locked}
          value={draft.text}
          onChange={(e) => onChange({ text: e.target.value })}
        />
      ) : (
        <>
          {result.some((part) => part.changed) && <Text>Чуть точнее:</Text>}
          {result.length > 0 && (
            <div
              lang={language}
              className="rounded-2xl bg-secondary px-5 py-4 text-lg wrap-break-word whitespace-pre-wrap"
            >
              {result.map((part, i) => (
                <span
                  key={`${i}-${part.text}`}
                  className={cn(part.changed && "font-bold text-changed")}
                >
                  {script(part.text)}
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
        </>
      )}
      <Text variant="muted">{wordsLabel(own)}</Text>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!editing && onEdit && (
          <Button type="button" variant="link" onClick={onEdit}>
            Изменить текст
          </Button>
        )}
        {action}
      </div>
    </>
  );
}
