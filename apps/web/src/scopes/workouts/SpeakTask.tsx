// «Переведите вслух»: the Learner says the Russian text in the learned language, reads what the app
// heard, then asks for the check. After a failed recognition the translation can be typed too.
import { Button } from "@/components/ui/button.tsx";
import type { SpeakTask } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Typed } from "./BuildTasks.tsx";
import { Actions, judged, type KindProps, Question } from "./task.tsx";
import { Heard, Quiet, type Speaking, Voice } from "./Voice.tsx";

export function Speak({
  task,
  sent,
  verdict,
  onAnswer,
  hint,
  help,
  speaking,
  sheets,
}: KindProps<SpeakTask> & { speaking: Speaking }) {
  const { heard, off, leaving, typing } = speaking;
  // Nothing more to record: the task has its answer, or voice is off.
  const over = sent !== undefined || off !== undefined;
  const question = <Question>{task.text}</Question>;

  if (task.noRecording || typing)
    return (
      <Typed
        sent={sent}
        verdict={verdict}
        onAnswer={onAnswer}
        hint={hint}
        help={help}
        sheets={sheets}
        speaking={task.noRecording ? undefined : speaking}
      >
        {question}
      </Typed>
    );
  return sheets(
    question,
    <>
      {sent === undefined ? (
        <Voice speaking={speaking} />
      ) : (
        heard && <Heard text={heard} right={judged(verdict)} />
      )}
      {!over && (
        <>
          <Actions hint={hint} help={help}>
            {heard && (
              <Button
                type="button"
                size="xl"
                disabled={leaving}
                onClick={() => onAnswer({ checkHeard: true })}
              >
                Проверить
              </Button>
            )}
          </Actions>
          <Quiet speaking={speaking} />
        </>
      )}
    </>,
  );
}
