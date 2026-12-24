// The mark «Знаю» of a word, for «Словарь» and «Тренажёр»: «Уже знаю» puts it on, «Отменить» and
// «Вернуть в тренировки» remove it. It shows at once, also on the answer of the Dictionary the app
// holds; a save that fails takes it back and offers to try again.
import {
  getProfilesGetDictionaryQueryKey,
  type profilesGetDictionaryResponse,
  useProfilesSetDictionaryWordKnown,
} from "@airepetitor/contract/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { markWord } from "./dictionary.ts";

/** How long the message of a mark offers to take it back. */
const UNDO_MS = 7000;

export interface MarkedWord {
  id: string;
  /** The word as the messages name it. A task that hides its word names none. */
  name?: string;
}

/** What the bar at the bottom says: a mark that can be taken back, or a change that was not saved. */
interface Notice {
  message: string;
  action: string;
  failed?: true;
  onAction: () => void;
}

export function useKnownMark(profileId: string) {
  const queryClient = useQueryClient();
  const queryKey = getProfilesGetDictionaryQueryKey(profileId);
  const save = useProfilesSetDictionaryWordKnown({
    mutation: {
      retry: 2,
      // With no network the save fails and the Learner is told; the request does not just wait.
      networkMode: "always",
      // One at a time with the moves of words, so that taking a mark back never reaches the API
      // before the mark.
      scope: { id: `dictionary-${profileId}` },
    },
  });
  const [notice, setNotice] = useState<Notice>();
  // The mark each word has on this screen, also for a screen that does not read the Dictionary.
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  // The number of the last change of each word: an earlier one has nothing more to say.
  const changes = useRef(new Map<string, number>());

  useEffect(() => {
    if (!notice || notice.failed) return;
    const timer = setTimeout(() => setNotice(undefined), UNDO_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const show = async (wordId: string, known: boolean) => {
    setMarks((all) => ({ ...all, [wordId]: known }));
    // A read on its way could bring the word as it was before.
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<profilesGetDictionaryResponse>(queryKey, (res) =>
      res?.status === 200 ? { ...res, data: markWord(res.data, wordId, known) } : res,
    );
  };

  /** Puts the mark on a word or removes it. `onSaved` runs when the change is the saved one. */
  const mark = (word: MarkedWord, known: boolean, onSaved?: () => void) => {
    const change = (changes.current.get(word.id) ?? 0) + 1;
    changes.current.set(word.id, change);
    const last = () => changes.current.get(word.id) === change;
    const named = word.name ? `«${word.name}»` : undefined;
    setNotice(
      known
        ? {
            message: `Слово ${named ? `${named} ` : ""}отмечено «Знаю»`,
            action: "Отменить",
            onAction: () => mark(word, false),
          }
        : undefined,
    );
    const send = async () => {
      await show(word.id, known);
      try {
        const res = await save.mutateAsync({ profileId, wordId: word.id, data: { known } });
        if (res.status !== 200) throw new Error(`The mark was refused: ${res.status}`);
        // Not while another change waits: the answer would not have it.
        if (!queryClient.isMutating()) void queryClient.invalidateQueries({ queryKey });
        if (last()) onSaved?.();
      } catch {
        if (!last()) return;
        await show(word.id, !known);
        setNotice({
          message: known
            ? `Не получилось отметить ${named ?? "слово"}. Отметки «Знаю» нет.`
            : `Не получилось вернуть ${named ?? "слово"} в тренировки. Отметка «Знаю» осталась.`,
          action: "Повторить",
          failed: true,
          onAction: () => mark(word, known, onSaved),
        });
      }
    };
    void send();
  };

  /** Takes the message away, for the message of another change. */
  const dismiss = () => setNotice(undefined);

  return { notice, marks, mark, dismiss };
}
