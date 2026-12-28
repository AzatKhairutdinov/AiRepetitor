// The voice of a task, for «Переведите вслух» and «Ответьте собеседнику»: the Learner records, reads
// what the app heard, and records again at no cost to the word. A recording that the app could not
// recognise goes again as it is. Without voice the session goes on in text.
import { Banner } from "@/components/kit/banner.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { useVoiceRecorder } from "@/shared/voice/useVoiceRecorder.ts";
import { Marked, noticeClass } from "./task.tsx";

/** A recording stops by itself after this time. */
const LONGEST_SECONDS = 30;
/** Enough for speech; 30 seconds stay far below the 1 MB the API takes. */
const BITS_PER_SECOND = 64_000;

const NOTHING_HEARD = "Ничего не слышно. Скажите ещё раз.";
const NOTHING_HEARD_LAST = "Ничего не слышно. Напишите ответ.";
const NOT_RECORDED = "Не удалось записать голос. Скажите ещё раз.";
/** Why voice goes off when the device gives no microphone. */
const NO_MICROPHONE = {
  noMicrophone: "Микрофон не найден. Дальше будут задания с текстом.",
  refused:
    "Нет доступа к микрофону. Дальше будут задания с текстом. Разрешить доступ можно в настройках браузера.",
};

/** What a task with voice gets from the session. */
export interface Speaking {
  /** What the app heard on this task: empty when it heard nothing. */
  heard?: string;
  /** Why voice is off from now on, said on the task where it went off. */
  off?: string;
  /** Why the app did not take the last recording. */
  trouble?: string;
  /** Why recognition of the last recording failed: the same one can go again. */
  failed?: string;
  /** The session cannot pay one more recording of this task. */
  last?: boolean;
  /** Recognition failed on this task, or it heard nothing and takes no more: the answer can be typed. */
  typing?: boolean;
  /** Voice is off: the Learner or the device cannot use it, or the session gives no more. */
  quiet: boolean;
  /** A recording is on its way. */
  sending: boolean;
  /** The next task is on its way. */
  leaving: boolean;
  /** A new recording starts: what came of the one before goes. */
  onStart: () => void;
  onRecorded: (recording: File) => void;
  /** «Попробовать ещё раз»: the last recording goes again. */
  onRetry: () => void;
  /** The device gives no microphone. */
  onNoMicrophone: (reason: string) => void;
  /** «Сейчас не могу говорить». */
  onQuiet: () => void;
}

/** What the app heard, as it was heard: Serbian stays in Latin script. */
export function Heard({
  text,
  right,
}: {
  text: string;
  /** What the check found, once it did. */
  right?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 text-center">
      <Text variant="muted">Приложение услышало</Text>
      <Text className="text-lg wrap-break-word">
        {right === undefined ? text : <Marked right={right}>{text}</Marked>}
      </Text>
    </div>
  );
}

/**
 * The heard text, what came of the recording and the button that records, or that sends a failed
 * recording again. A running recording is dropped when this part leaves the screen.
 */
export function Voice({ speaking }: { speaking: Speaking }) {
  const { heard, off, trouble, failed, last, sending, leaving } = speaking;
  const { onStart, onRecorded, onRetry, onNoMicrophone } = speaking;
  const voice = useVoiceRecorder(onRecorded, {
    maxSeconds: LONGEST_SECONDS,
    bitsPerSecond: BITS_PER_SECOND,
    onFailed: (problem) => {
      if (problem !== "failed") onNoMicrophone(NO_MICROPHONE[problem]);
    },
  });
  const recording = voice.state.kind === "recording";
  const notRecorded = voice.state.kind === "failed" && voice.state.problem === "failed";
  const nothing = last ? NOTHING_HEARD_LAST : NOTHING_HEARD;
  const message =
    recording || sending
      ? undefined
      : (off ??
        failed ??
        (notRecorded ? NOT_RECORDED : (trouble ?? (heard === "" ? nothing : undefined))));

  return (
    <>
      {heard && <Heard text={heard} />}
      {message && (
        <Banner tone="hint" className={noticeClass}>
          {message}
        </Banner>
      )}
      {off === undefined && (recording || sending || failed || !last) && (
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
          ) : failed ? (
            <Button type="button" size="xl" disabled={leaving} onClick={onRetry}>
              Попробовать ещё раз
            </Button>
          ) : (
            <Button
              type="button"
              size="xl"
              variant={heard ? "tint" : "default"}
              disabled={leaving}
              onClick={() => {
                onStart();
                void voice.start();
              }}
            >
              {heard ? "Сказать ещё раз" : "Говорить"}
            </Button>
          )}
        </div>
      )}
    </>
  );
}

/** «Сейчас не могу говорить»: voice goes off for the rest of the session. */
export function Quiet({ speaking }: { speaking: Speaking }) {
  return (
    <Button
      type="button"
      variant="plain"
      className="self-center"
      disabled={speaking.leaving}
      onClick={speaking.onQuiet}
    >
      Сейчас не могу говорить
    </Button>
  );
}
