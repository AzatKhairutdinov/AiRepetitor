// «Прочитать» of «Домашка»: a text, 4 questions with answers to choose from and 2 questions for
// answers in own words. After the check each question shows how it went.
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Text } from "@/components/ui/text.tsx";
import type {
  HomeworkQuestion,
  HomeworkReading,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { type PartProps, readScore } from "./homeworkPart.tsx";

/** How one answer in own words went: its right form, or a sample after «Можно так». */
function Judged({
  question: { right, corrected, text, sample },
  script,
}: {
  question: HomeworkQuestion;
  script: PartProps["script"];
}) {
  if (right)
    return (
      <Text>
        {corrected ? "Чуть точнее: " : "Верно: "}
        <b>{script(text!)}</b>
      </Text>
    );
  return (
    <>
      {/* With no money left nothing judged the answer, so it stays as written. */}
      {text && <Text>Ваш ответ: {script(text)}</Text>}
      {sample && (
        <Text>
          Можно так: <b>{script(sample)}</b>
        </Text>
      )}
    </>
  );
}

export function HomeworkRead({
  read,
  draft,
  language,
  inLanguage,
  script,
  locked,
  onChange,
  action,
}: PartProps & {
  read: HomeworkReading;
  /** «по-испански». */
  inLanguage: string;
}) {
  const { checked } = read;
  const choose = (question: number, option: number) =>
    onChange({ choices: draft.choices.map((was, i) => (i === question ? option : was)) });
  const write = (question: number, text: string) =>
    onChange({ questions: draft.questions.map((was, i) => (i === question ? text : was)) });
  return (
    <>
      <Text as="h2" variant="heading">
        {read.title}
      </Text>
      <Text variant="muted">
        Прочитайте текст и ответьте на вопросы. Текст остаётся на экране.
      </Text>
      <div
        lang={language}
        className="rounded-2xl bg-secondary px-5 py-4 text-lg wrap-break-word whitespace-pre-line"
      >
        {script(read.text)}
      </div>
      <ol className="m-0 flex list-none flex-col gap-5 p-0">
        {read.choices.map(({ question, options, chosen, answer }, i) => (
          <li key={question} className="flex flex-col gap-2">
            <Text lang={language} className="font-semibold">
              {i + 1}. {script(question)}
            </Text>
            <div lang={language} className="flex flex-wrap gap-2">
              {options.map((option, n) => {
                const mine = (checked ? chosen : draft.choices[i]) === n;
                const right = checked && answer === n;
                return (
                  <Button
                    key={option}
                    type="button"
                    size="choice"
                    variant={
                      right || (!checked && mine) ? "default" : mine ? "destructive" : "secondary"
                    }
                    aria-pressed={mine}
                    aria-disabled={checked || locked}
                    onClick={() => {
                      if (!checked && !locked) choose(i, n);
                    }}
                  >
                    <span className="min-w-0">
                      {right ? "✓ " : checked && mine ? "✗ " : ""}
                      {script(option)}
                    </span>
                  </Button>
                );
              })}
            </div>
          </li>
        ))}
        {read.questions.map((question, i) => {
          const number = read.choices.length + i + 1;
          return (
            <li key={question.question} className="flex flex-col gap-2">
              <Text lang={language} className="font-semibold">
                {number}. {script(question.question)}
              </Text>
              {checked ? (
                <Judged question={question} script={script} />
              ) : (
                <Input
                  lang={language}
                  aria-label={`Ответ на вопрос ${number}`}
                  placeholder={`Ответьте ${inLanguage}`}
                  autoComplete="off"
                  disabled={locked}
                  value={draft.questions[i]}
                  onChange={(e) => write(i, e.target.value)}
                />
              )}
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {checked && <Text variant="heading">{readScore(read)}</Text>}
        {action}
      </div>
    </>
  );
}
