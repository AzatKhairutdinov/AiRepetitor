import { PickerList } from "@/components/kit/picker.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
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
  const items = groups.toReversed().flatMap((group) =>
    group.topics.map((topic) => ({
      id: topic.key,
      label: topic.title,
      group: group.title,
      current: !unsorted && topic.title === word.topic,
    })),
  );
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
        <div className="-mx-4 min-w-0">
          <PickerList
            items={items}
            onChoose={(key) => {
              onClose();
              const topic = groups.flatMap((g) => g.topics).find((t) => t.key === key);
              if (topic && (unsorted || topic.title !== word.topic)) onChoose(topic);
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
