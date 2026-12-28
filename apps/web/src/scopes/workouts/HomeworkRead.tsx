// «Прочитать» of «Домашка»: a text, 4 questions with answers to choose from and 2 questions for
// answers in own words. A blue pen circles the choice. After the check the right answer has a blue
// circle and a wrong choice a red one.
import { CircledButton } from "@/components/kit/circled.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Text } from "@/components/ui/text.tsx";
import type {
  HomeworkQuestion,
  HomeworkReading,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { type PartProps, readScore, Sheets } from "./homeworkPart.tsx";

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
  head,
  foot,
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
    <Sheets
      left={
        <>
          {head}
          <Text as="h2" variant="heading">
            {read.title}
          </Text>
          <div lang={language} className="text-lg leading-9 wrap-break-word whitespace-pre-line">
            {script(read.text)}
          </div>
        </>
      }
      right={
        <>
          {!checked && <Text variant="muted">Обведите правильный ответ.</Text>}
          <ol className="m-0 flex list-none flex-col gap-5 p-0">
            {read.choices.map(({ question, options, chosen, answer }, i) => (
              <li key={question} className="flex flex-col gap-2">
                <Text lang={language} className="font-semibold">
                  <span className="mr-1">{i + 1}.</span> {script(question)}
                </Text>
                {/* Room for the circles that are drawn round the answers. */}
                <div lang={language} className="flex flex-wrap gap-x-7 gap-y-1 px-3.5">
                  {options.map((option, n) => {
                    const mine = (checked ? chosen : draft.choices[i]) === n;
                    const right = checked && answer === n;
                    const wrong = checked && mine && !right;
                    return (
                      <CircledButton
                        key={option}
                        type="button"
                        mark={right ? "right" : wrong ? "wrong" : "none"}
                        aria-pressed={mine}
                        aria-disabled={checked || locked}
                        onClick={() => {
                          if (!checked && !locked) choose(i, n);
                        }}
                      >
                        {script(option)}
                        {(right || wrong) && (
                          <span lang="ru" className="sr-only">
                            {right ? ", верный ответ" : ", неверно"}
                          </span>
                        )}
                      </CircledButton>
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
                    <span className="mr-1">{number}.</span> {script(question.question)}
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
          {checked && <Text variant="heading">{`Верно ${readScore(read)}`}</Text>}
          {action}
          {foot}
        </>
      }
    />
  );
}
