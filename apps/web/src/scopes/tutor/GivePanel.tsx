import { TickBox } from "@/components/kit/drawn.tsx";
import { Button } from "@/components/ui/button.tsx";
import { FieldError } from "@/components/ui/field.tsx";
import { Text } from "@/components/ui/text.tsx";
import type { ClassLearner } from "../../../../../libs/contract/src/client/api.schemas.ts";

/** «Кому выдать»: the learners of the class, each with a tick. */
export function GivePanel({
  learners,
  ticked,
  problem,
  busy,
  onTick,
  onGive,
  onCancel,
}: {
  learners: ClassLearner[];
  ticked: string[];
  problem?: string;
  busy: boolean;
  onTick: (ids: string[]) => void;
  onGive: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="flex w-full flex-col items-start gap-2">
      <Text as="h2" variant="heading">
        Кому выдать
      </Text>
      <ul className="m-0 w-full list-none p-0">
        {learners.map((learner) => {
          const checked = ticked.includes(learner.id);
          return (
            <li key={learner.id}>
              <Button
                type="button"
                role="checkbox"
                aria-checked={checked}
                variant="row"
                size="row"
                onClick={() =>
                  onTick(
                    checked ? ticked.filter((id) => id !== learner.id) : [...ticked, learner.id],
                  )
                }
              >
                <span className="flex min-w-0 items-center gap-2">
                  <TickBox checked={checked} />
                  <span className="min-w-0 wrap-break-word">{learner.name}</span>
                </span>
              </Button>
            </li>
          );
        })}
      </ul>
      {problem && <FieldError>{problem}</FieldError>}
      <div className="flex flex-wrap items-center gap-4">
        <Button type="button" disabled={busy} onClick={onGive}>
          Выдать урок
        </Button>
        <Button type="button" variant="link" size="flush" disabled={busy} onClick={onCancel}>
          Отмена
        </Button>
      </div>
    </div>
  );
}
