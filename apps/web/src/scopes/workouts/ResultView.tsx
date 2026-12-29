// «Готово»: what the session gave and «Что вернётся».
import { useTrainerGetResult } from "@airepetitor/contract/react-query";
import { Banner } from "@/components/kit/banner.tsx";
import { Doodles } from "@/components/kit/doodles.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Spread, SpreadRow } from "@/components/kit/spread.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { counted } from "@/shared/labels.ts";
import type { WorkoutResult } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Column } from "./column.tsx";
import { Failure } from "./Failure.tsx";
import { noticeClass, whenBack } from "./task.tsx";

interface Actions {
  /** «Ещё 10 минут». */
  onAgain: () => void;
  /** «Закончить»: back to the start screen. */
  onLeave: () => void;
}

/** «14 заданий за 10 минут. 12 верных с первого раза.» */
export const resultText = ({ tasks, minutes, rightFirst }: WorkoutResult) =>
  `${counted(tasks, "задание", "задания", "заданий")} за ${counted(minutes, "минуту", "минуты", "минут")}. ` +
  `${counted(rightFirst, "верное", "верных", "верных")} с первого раза.`;

/**
 * Each word and rule of the session once: its translation, or the Topic of the rule, and when it
 * comes back. On a narrow screen the translation stands under the word, so that a word has room to
 * stay whole. Under them, the Topics to read again.
 */
function Returns({ words, reread }: { words: WorkoutResult["returns"]; reread: string[] }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <Text as="h2" variant="heading">
        Что вернётся
      </Text>
      <ul className="m-0 flex list-none flex-col p-0">
        {words.map(({ word, translation, days }) => (
          <li
            key={`${word}:${translation}`}
            className="flex items-center gap-3 border-t border-border py-3"
          >
            <div className="flex min-w-0 flex-1 flex-col xl:flex-row xl:items-center xl:gap-3">
              <b className="min-w-0 wrap-break-word xl:flex-1">{word}</b>
              <span className="min-w-0 wrap-break-word xl:flex-1">{translation}</span>
            </div>
            <span className="flex shrink-0 justify-end xl:w-28">
              <Badge variant={days <= 1 ? "warn" : "secondary"}>{whenBack(days)}</Badge>
            </span>
          </li>
        ))}
      </ul>
      {reread.length > 0 && (
        <Banner tone="hint" className={noticeClass} title="Стоит перечитать">
          {reread.map((topic) => (
            <div key={topic}>Две ошибки или больше в теме «{topic}» в учебнике.</div>
          ))}
        </Banner>
      )}
    </section>
  );
}

export function ResultView({
  result,
  script = (text) => text,
  onAgain,
  onLeave,
}: Actions & {
  result: WorkoutResult;
  /** Shows a text of the learned language in the chosen script. */
  script?: (text: string) => string;
}) {
  const tomorrow = result.returns.filter((w) => !w.rule && w.days <= 1).length;
  return (
    <Spread>
      <SpreadRow
        left={
          <Column className="gap-4">
            <Text as="h1" variant="sheetTitle">
              Готово
            </Text>
            <Text variant="lead">{resultText(result)}</Text>
            {result.written > 0 && (
              <Text variant="lead" className="text-foreground">
                <b>{counted(result.written, "слово", "слова", "слов")}</b> вы теперь пишете сами.
              </Text>
            )}
            {tomorrow > 0 && (
              <Text variant="lead" className="text-foreground">
                <b>{counted(tomorrow, "слово", "слова", "слов")}</b>{" "}
                {tomorrow % 10 === 1 && tomorrow % 100 !== 11 ? "вернётся" : "вернутся"} завтра.
              </Text>
            )}
            <div className="flex flex-wrap gap-2 pt-6">
              <Button type="button" size="xl" onClick={onAgain}>
                Ещё 10 минут
              </Button>
              <Button type="button" variant="tint" size="xl" onClick={onLeave}>
                Закончить
              </Button>
            </div>
          </Column>
        }
        right={
          result.returns.length > 0 && (
            <Column>
              <Returns
                words={result.returns.map((w) => ({ ...w, word: script(w.word) }))}
                reread={result.reread}
              />
            </Column>
          )
        }
      />
      <Doodles screen="result" place="corner" />
    </Spread>
  );
}

export function ResultScreen({
  profileId,
  workoutId,
  ...view
}: Actions & { profileId: string; workoutId: string; script: (text: string) => string }) {
  const { data: res, isError, refetch } = useTrainerGetResult(profileId, workoutId);
  if ((isError && !res) || (res && res.status !== 200))
    return (
      <Failure
        reason="Не удалось показать итог. Ваши ответы сохранены."
        action="Повторить"
        run={() => void refetch()}
      />
    );
  if (!res) return <Loading />;
  return <ResultView result={res.data} {...view} />;
}
