// «Повторите вслух»: the Learner says the phrase, reads what the app heard, then asks for the check.
// «Сказать ещё раз» records again at no cost to the word. Without voice the session goes on in text.
import { Banner } from "@/components/kit/banner.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { useVoiceRecorder } from "@/shared/voice/useVoiceRecorder.ts";
import type { SpeakTask } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Actions, noticeClass, Stage, type TaskProps } from "./task.tsx";

/** A recording stops by itself after this time. */
const LONGEST_SECONDS = 30;
/** Enough for speech; 30 seconds stay far below the 1 MB the API takes. */
const BITS_PER_SECOND = 64_000;

const NOTHING_HEARD = "Ничего не слышно. Скажите ещё раз.";
const NOT_RECORDED = "Не удалось записать голос. Скажите ещё раз.";
/** Why voice goes off when the device gives no microphone. */
const NO_MICROPHONE = {
  noMicrophone: "Микрофон не найден. Дальше будут задания с текстом.",
  refused:
    "Нет доступа к микрофону. Дальше будут задания с текстом. Разрешить доступ можно в настройках браузера.",
};

/** What «Повторите вслух» gets from the session. */
export interface Speaking {
  /** What the app heard on this task: empty when it heard nothing. */
  heard?: string;
  /** Why voice is off from now on. */
  off?: string;
  /** Why the app did not take the last recording. */
  trouble?: string;
  /** A recording is on its way. */
  sending: boolean;
  /** The next task is on its way. */
  leaving: boolean;
  onRecorded: (recording: File) => void;
  /** The device gives no microphone. */
  onNoMicrophone: (reason: string) => void;
  /** «Сейчас не могу говорить». */
  onQuiet: () => void;
}

export function Speak({
  task,
  sent,
  script,
  onAnswer,
  hint,
  help,
  speaking,
}: TaskProps<SpeakTask> & { speaking: Speaking }) {
  const { heard, off, trouble, sending, leaving, onRecorded, onNoMicrophone, onQuiet } = speaking;
  const voice = useVoiceRecorder(onRecorded, {
    maxSeconds: LONGEST_SECONDS,
    bitsPerSecond: BITS_PER_SECOND,
    onFailed: (problem) => {
      if (problem !== "failed") onNoMicrophone(NO_MICROPHONE[problem]);
    },
  });
  const recording = voice.state.kind === "recording";
  const busy = recording || sending;
  // Nothing more to record: the task has its answer, or voice is off.
  const over = sent !== undefined || off !== undefined;
  const notRecorded = voice.state.kind === "failed" && voice.state.problem === "failed";
  // A new recording takes the place of the text and of the message before.
  const text = busy ? undefined : heard;
  const message = busy
    ? undefined
    : (off ??
      (notRecorded ? NOT_RECORDED : (trouble ?? (heard === "" ? NOTHING_HEARD : undefined))));

  return (
    <>
      <Stage>
        <Text variant="question" className="text-center wrap-break-word">
          {script(task.phrase)}
        </Text>
        {text && (
          <div className="flex flex-col gap-1 text-center">
            <Text variant="muted">Приложение услышало</Text>
            {/* As it was heard: Serbian stays in Latin script. */}
            <Text className="text-lg wrap-break-word">{text}</Text>
          </div>
        )}
        {message && (
          <Banner tone="hint" className={noticeClass}>
            {message}
          </Banner>
        )}
        {!over && (
          <div className="flex flex-col items-center gap-2">
            {recording ? (
              <>
                <Button type="button" size="xl" onClick={() => void voice.stop()}>
                  Стоп
                </Button>
                <Text variant="muted" role="status">
                  Идёт запись…
                </Text>
              </>
            ) : sending ? (
              <Text variant="muted" role="status">
                Слушаем запись…
              </Text>
            ) : (
              <Button
                type="button"
                size="xl"
                variant={text ? "tint" : "default"}
                disabled={leaving}
                onClick={() => void voice.start()}
              >
                {text ? "Сказать ещё раз" : "Говорить"}
              </Button>
            )}
          </div>
        )}
      </Stage>
      {!over && (
        <>
          <Actions hint={hint} help={help}>
            {text && (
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
          <Button
            type="button"
            variant="plain"
            className="self-center"
            disabled={leaving}
            onClick={onQuiet}
          >
            Сейчас не могу говорить
          </Button>
        </>
      )}
    </>
  );
}
