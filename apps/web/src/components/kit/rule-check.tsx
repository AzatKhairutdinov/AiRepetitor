/** «Здесь ошибка» at a rule: a faint button, the field «Что не так?», the answer of the check and «Вернуть, как было». */
import { type ReactNode, useId, useState } from "react";
import type {
  RuleCheckResult,
  RuleTakeBack,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Button } from "../ui/button.tsx";
import { Field, FieldLabel } from "../ui/field.tsx";
import { Text } from "../ui/text.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { Banner } from "./banner.tsx";

// For a request that got no answer. The API writes its own reasons.
const CHECK_FAILED = "Проверить не получилось. Правило осталось прежним.";
const TAKE_BACK_FAILED = "Не получилось вернуть старый текст. Правило осталось прежним.";
const RESTORED = "Вернули старый текст.";

const TONE = {
  fixed: "right",
  right: "info",
  failed: "error",
  limit: "hint",
  changed: "info",
  restored: "info",
} as const;

const asIs = (text: string): ReactNode => text;

/**
 * What a check or a take-back answered, what it changed, and «Повторить» after a failure. `show`
 * writes a text of the rule, e.g. in the script that the Learner chose.
 */
function RuleCheckOutcome({
  status,
  text,
  changes = [],
  onRetry,
  show = asIs,
}: {
  status: keyof typeof TONE;
  text: string;
  changes?: RuleCheckResult["changes"];
  onRetry?: () => void;
  show?: (text: string) => ReactNode;
}) {
  return (
    <div className="mt-2 flex flex-col gap-2">
      <Banner tone={TONE[status]}>{show(text)}</Banner>
      {changes.length > 0 && (
        <div>
          <Text variant="small" className="font-semibold">
            Что изменилось
          </Text>
          <ul className="my-1 pl-5">
            {changes.map(({ before, after }, i) => (
              <li key={i} className="mb-2">
                {before && <Text className="text-muted-foreground">Было: {show(before)}</Text>}
                {after && <Text>Стало: {show(after)}</Text>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {status === "failed" && onRetry && (
        <Button variant="outline" size="sm" className="self-start" onClick={onRetry}>
          Повторить
        </Button>
      )}
    </div>
  );
}

interface Answer {
  status: keyof typeof TONE;
  text: string;
  changes?: RuleCheckResult["changes"];
  checkId?: string;
  retry?: () => void;
}

/**
 * «Здесь ошибка» of one rule. The note lives only here, until the check answers. `check` and
 * `takeBack` reject when no answer came.
 */
function RuleCheck({
  checkId,
  check,
  takeBack,
  show,
}: {
  /** A fix of this rule that can still be taken back. */
  checkId?: string;
  check: (note?: string) => Promise<RuleCheckResult>;
  takeBack: (checkId: string) => Promise<RuleTakeBack>;
  show?: (text: string) => ReactNode;
}) {
  const noteId = useId();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [wait, setWait] = useState<string>();
  const [answer, setAnswer] = useState<Answer>();

  const run = async () => {
    setAsking(false);
    setAnswer(undefined);
    setWait("Проверяем правило…");
    const result = await check(note.trim() || undefined).catch((): RuleCheckResult => ({
      status: "failed",
      text: CHECK_FAILED,
      changes: [],
    }));
    // «Повторить» sends the same note again.
    if (result.status !== "failed") setNote("");
    setAnswer({ ...result, retry: () => void run() });
    setWait(undefined);
  };

  const restore = async (id: string) => {
    setAnswer(undefined);
    setWait("Возвращаем старый текст…");
    const { status, text } = await takeBack(id).catch((): RuleTakeBack => ({
      status: "failed",
      text: TAKE_BACK_FAILED,
    }));
    setAnswer({ status, text: text ?? RESTORED, retry: () => void restore(id) });
    setWait(undefined);
  };

  const fix = checkId ?? answer?.checkId;
  // After a refused or a failed take-back the button would only repeat what the answer says.
  const takeable = answer?.status === "changed" || answer?.status === "failed" ? undefined : fix;

  return (
    <div className="my-2 print:hidden">
      <div className="flex justify-end">
        <Button
          variant="faint"
          size="sm"
          aria-expanded={asking}
          disabled={wait !== undefined}
          onClick={() => setAsking(!asking)}
        >
          Здесь ошибка
        </Button>
      </div>
      {asking && (
        <Field className="mt-2">
          <FieldLabel htmlFor={noteId}>Что не так?</FieldLabel>
          <Textarea
            id={noteId}
            rows={2}
            maxLength={500}
            placeholder="Можно не писать"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <Button size="sm" className="self-end" onClick={() => void run()}>
            Проверить
          </Button>
        </Field>
      )}
      {wait && (
        <Text variant="muted" role="status">
          {wait}
        </Text>
      )}
      {answer && <RuleCheckOutcome {...answer} onRetry={answer.retry} show={show} />}
      {takeable && (
        <div className="flex justify-end">
          <Button
            variant="plain"
            size="sm"
            disabled={wait !== undefined}
            onClick={() => void restore(takeable)}
          >
            Вернуть, как было
          </Button>
        </div>
      )}
    </div>
  );
}

export { RuleCheck, RuleCheckOutcome };
