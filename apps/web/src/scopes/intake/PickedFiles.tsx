import { Button } from "@/components/ui/button.tsx";
import { FieldError } from "@/components/ui/field.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import type { Picked } from "./useUploadFiles.ts";

interface Props {
  picked: Picked[];
  /** The files are on their way or were sent: none may be swapped or removed. */
  locked: boolean;
  /** The bar of each file; on unless the screen shows it only while the files are sent. */
  bars?: boolean;
  /** «Убрать» is a text link at the right edge, as on the files step of the entry. */
  link?: boolean;
  onRemove: (id: string) => void;
  /** The Learner swaps a file that failed the check for another one. */
  onReplace: (id: string) => void;
}

/** The files picked for a lesson: each with its bar or why it cannot go, and «Убрать». */
export function PickedFiles({ picked, locked, bars = true, link, onRemove, onReplace }: Props) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {picked.map((p) => (
        <li key={p.id} className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 break-words">{p.file.name}</span>
            {p.problem && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={locked}
                onClick={() => onReplace(p.id)}
              >
                Загрузить другой файл
              </Button>
            )}
            {!locked && (
              <Button
                type="button"
                variant={link ? "link" : "ghost"}
                size={link ? "flush" : "sm"}
                onClick={() => onRemove(p.id)}
                aria-label={`Убрать ${p.file.name}`}
              >
                Убрать
              </Button>
            )}
          </div>
          {p.problem ? (
            <FieldError>{p.problem}</FieldError>
          ) : (
            bars && <Progress value={p.progress * 100} aria-label={`Загрузка ${p.file.name}`} />
          )}
        </li>
      ))}
    </ul>
  );
}
