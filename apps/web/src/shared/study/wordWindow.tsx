// The window of a tapped word, by the word: its base form and its translation, and «В словарь».
import {
  getProfilesGetDictionaryQueryKey,
  profilesTranslateWord,
  useProfilesAddDictionaryWord,
} from "@airepetitor/contract/react-query";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { WordTranslateRequest } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Button } from "@/components/ui/button.tsx";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";

/** A word that the Learner tapped. */
export interface Tapped {
  /** A new one for each tap, so a window starts empty. */
  key: number;
  element: HTMLElement;
  profileId: string;
  request: WordTranslateRequest;
  /** The word as the page shows it. */
  word: string;
}

// For a request that got no answer. The API writes its own reasons.
const TRANSLATE_FAILED = "Не удалось перевести";
const ADD_FAILED = "Не получилось добавить слово в «Словарь».";

const fold = (text: string) => text.toLocaleLowerCase();

/** «la casa», «l'été»: the base form with its article, where it has one. */
const withArticle = (base: string, article?: string) =>
  article ? `${article}${/['’]$/.test(article) ? "" : " "}${base}` : base;

/** What the window says of the word, with the button that fits it. */
function Translation({
  profileId,
  request,
  script,
  canAdd,
}: Pick<Tapped, "profileId" | "request"> & {
  script: (text: string) => string;
  canAdd: boolean;
}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["translateWord", profileId, request],
    queryFn: async () => {
      const answer = await profilesTranslateWord(profileId, request);
      if (answer.status !== 200) throw new Error(`No translation: ${answer.status}`);
      return answer.data;
    },
    // The API keeps each answer, so a window that opens again asks it again.
    gcTime: 0,
    staleTime: Infinity,
    retry: 1,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    networkMode: "always",
  });
  const add = useProfilesAddDictionaryWord({
    mutation: {
      retry: 1,
      networkMode: "always",
      onSuccess: () =>
        queryClient.invalidateQueries({ queryKey: getProfilesGetDictionaryQueryKey(profileId) }),
    },
  });

  if (query.isFetching) return <Text variant="muted">Перевожу…</Text>;
  const answer = query.data;
  // A closed class lesson has no new translations, so «Повторить» would bring none.
  if (answer?.state === "limit" || answer?.state === "closed") return <Text>{answer.text}</Text>;
  if (!answer || answer.state === "failed")
    return (
      <div className="flex flex-col items-start gap-2">
        <Text>{answer?.text ?? TRANSLATE_FAILED}</Text>
        <Button variant="outline" onClick={() => void query.refetch()}>
          Повторить
        </Button>
      </div>
    );

  const { state, shown, base = shown, article, translation, formNote, inDictionary } = answer;
  const changed = ![base, withArticle(base, article)].map(fold).includes(fold(shown));
  const inWords = inDictionary || add.data?.status === 200;
  return (
    <div className="flex flex-col items-start gap-2">
      <Text className="wrap-anywhere">
        <span className={cn("font-bold text-primary", state === "usual" && "block")}>
          {script(withArticle(base, article))}
        </span>
        {state === "usual" ? "Обычное значение: " : " — "}
        {translation}
      </Text>
      {changed && (
        <Text variant="muted" className="wrap-anywhere">
          «{script(shown)}» — {formNote ? script(formNote) : "форма этого слова"}
        </Text>
      )}
      {inWords ? (
        <Text variant="muted" role="status">
          Уже в словаре
        </Text>
      ) : (
        canAdd &&
        state === "translated" && (
          <>
            {(add.isError || (add.data && add.data.status !== 200)) && (
              <Text variant="small" role="alert">
                {ADD_FAILED}
              </Text>
            )}
            <Button
              variant="tint"
              disabled={add.isPending}
              onClick={() => add.mutate({ profileId, data: request })}
            >
              В словарь
            </Button>
          </>
        )
      )}
    </div>
  );
}

/** The window by a tapped word. Escape, a tap elsewhere or a second tap on the word closes it. */
export function WordWindow({
  tapped: { element, profileId, request, word },
  script,
  canAdd = true,
  onClose,
}: {
  tapped: Tapped;
  script: (text: string) => string;
  /** `false` for a lesson that takes no change: no «В словарь». */
  canAdd?: boolean;
  onClose: () => void;
}) {
  const anchor = useRef(element);
  useEffect(() => {
    element.setAttribute("aria-expanded", "true");
    element.dataset.open = "";
    return () => {
      element.removeAttribute("aria-expanded");
      delete element.dataset.open;
    };
  }, [element]);

  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <PopoverAnchor virtualRef={anchor} />
      {/* Under the word, or over it when there is no room: it never covers the word. */}
      <PopoverContent
        side="bottom"
        className="p-4"
        aria-label={`Перевод слова «${word}»`}
        // The word closes its own window: without this, its tap would close and open it again.
        onInteractOutside={(event) => {
          if (element.contains(event.target as Node)) event.preventDefault();
        }}
        onEscapeKeyDown={() => element.focus({ preventScroll: true })}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <div aria-live="polite">
          <Translation profileId={profileId} request={request} script={script} canAdd={canAdd} />
        </div>
      </PopoverContent>
    </Popover>
  );
}
