import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Text } from "@/components/ui/text.tsx";
import type {
  DictionaryChoice,
  DictionaryChoiceGroup,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import type { Entry } from "./dictionary.ts";

/** The window that asks where a word goes: every fixed Topic, those of life first. */
export function TopicDialog({
  word,
  title,
  unsorted,
  groups,
  opener,
  onChoose,
  onClose,
}: {
  word: Entry;
  /** The word as the page shows it, with its translation. */
  title: string;
  /** The word waits in «Разобрать»: it has no Topic yet. */
  unsorted: boolean;
  /** As the Dictionary gives them: in the order of its Topics. */
  groups: readonly DictionaryChoiceGroup[];
  /** The button that opened the window and gets the focus back. */
  opener: HTMLElement;
  onChoose: (topic: DictionaryChoice) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        variant="sheet"
        closeLabel="Закрыть"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener.focus({ preventScroll: true });
        }}
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="leading-snug wrap-break-word">{title}</DialogTitle>
          <DialogDescription>
            {unsorted
              ? "Приложение не уверено. В какую тему положить?"
              : `Сейчас в теме «${word.topic}». Куда перенести?`}
          </DialogDescription>
        </DialogHeader>
        {groups.toReversed().map((group) => (
          <section key={group.title}>
            <Text as="h3" variant="muted" className="mb-2 font-semibold">
              {group.title}
            </Text>
            <div className="grid grid-cols-2 gap-1.5">
              {group.topics.map((topic) => {
                const current = !unsorted && topic.title === word.topic;
                return (
                  <Button
                    key={topic.key}
                    type="button"
                    size="option"
                    variant={current ? "default" : "line"}
                    aria-current={current || undefined}
                    onClick={() => {
                      onClose();
                      if (!current) onChoose(topic);
                    }}
                  >
                    {topic.title}
                  </Button>
                );
              })}
            </div>
          </section>
        ))}
      </DialogContent>
    </Dialog>
  );
}
