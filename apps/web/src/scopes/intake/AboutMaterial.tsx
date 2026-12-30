import { useState } from "react";
import { Banner } from "@/components/kit/banner.tsx";
import { glassClass } from "@/components/kit/glass.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { MATERIAL_STATUS, SOURCE_STATUS, TEXTBOOK_STATUS } from "@/shared/labels.ts";
import type { Material, Message } from "../../../../../libs/contract/src/client/api.schemas.ts";

const TIME = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });

/**
 * «О материале», the line under the lesson: the status, the Tutor's Chat, the files, «Сделать
 * заново» and «Удалить материал». It is closed under a ready lesson and open while Processing runs or after it failed.
 * In a read-only notebook the lesson takes no change: no «Повторить» and no «Удалить материал».
 */
export function AboutMaterial({
  material,
  messages,
  error,
  interrupted,
  deleting,
  onRetrySource,
  onDelete,
  redo,
  readOnly,
}: {
  material: Material;
  messages: readonly Message[];
  /** Why an action of this line failed. */
  error: string | null;
  /** The upload stopped halfway, so there is no file to retry. */
  interrupted: boolean;
  deleting: boolean;
  onRetrySource: (sourceId: string) => void;
  onDelete: () => void;
  /** «Сделать заново», when the lesson offers it; `blocked` says why it cannot start. */
  redo?: { blocked?: string; pending: boolean; onStart: () => void };
  readOnly?: boolean;
}) {
  // The Learner's own choice wins; until then the status decides.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const ready = material.status === "digestReady";

  return (
    <Collapsible
      open={chosen ?? !ready}
      onOpenChange={setChosen}
      className={cn(glassClass, "box-border rounded-panel p-2 print:hidden")}
    >
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost" className="group/about">
          <span
            className="inline-block transition-transform duration-150 group-data-[state=open]/about:rotate-90"
            aria-hidden="true"
          >
            ▸
          </span>
          О материале
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col items-start gap-4 px-4 pt-2 pb-4 wrap-break-word">
        {/* Until the lesson is ready, the status is at the top of the page. */}
        {ready && (
          <div className="flex flex-col gap-1">
            <Text>Статус: {MATERIAL_STATUS[material.status]}</Text>
            {material.textbookStatus && <Text>{TEXTBOOK_STATUS[material.textbookStatus]}</Text>}
          </div>
        )}
        <section aria-label="Чат">
          {messages.length === 0 ? (
            <Text>Репетитор ещё ничего не написал.</Text>
          ) : (
            <ol className="m-0 flex list-none flex-col gap-4 p-0">
              {messages.map((m) => (
                <li key={m.id}>
                  <strong>{m.author === "tutor" ? "Репетитор" : "Вы"}</strong>{" "}
                  <time dateTime={m.createdAt}>{TIME.format(new Date(m.createdAt))}</time>
                  <Text className="mt-1">{m.text}</Text>
                </li>
              ))}
            </ol>
          )}
        </section>
        <div>
          <Text as="h2" variant="subheading" className="mb-2">
            Исходники
          </Text>
          <ul className="m-0 pl-4">
            {material.sources.map((s) => (
              <li key={s.id} className="mb-2">
                {s.fileName} — {SOURCE_STATUS[s.status]}
                {s.errorReason && <Banner tone="error">{s.errorReason}</Banner>}
                {!readOnly &&
                  s.status === "failed" &&
                  material.status === "failed" &&
                  !interrupted && (
                    <Button
                      type="button"
                      size="sm"
                      className="mt-1"
                      onClick={() => onRetrySource(s.id)}
                    >
                      Повторить
                    </Button>
                  )}
              </li>
            ))}
          </ul>
        </div>
        {error && <Banner tone="error">{error}</Banner>}
        {redo?.blocked && <Text variant="muted">{redo.blocked}</Text>}
        <div className="flex flex-wrap gap-2">
          {redo && !redo.blocked && (
            <Button type="button" variant="outline" disabled={redo.pending} onClick={redo.onStart}>
              Сделать заново
            </Button>
          )}
          {!readOnly && (
            <Button type="button" variant="outline" disabled={deleting} onClick={onDelete}>
              Удалить материал
            </Button>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
