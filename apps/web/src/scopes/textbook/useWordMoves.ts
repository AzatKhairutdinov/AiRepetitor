// The moves of words between the Topics of «Словарь». A move shows at once, on the answer of the
// Dictionary the app holds; a save that fails puts the word back and offers to try again.
import {
  getProfilesGetDictionaryQueryKey,
  getProfilesMoveDictionaryWordMutationKey,
  type profilesGetDictionaryResponse,
  useProfilesMoveDictionaryWord,
} from "@airepetitor/contract/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { MoveDictionaryWordRequest } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { NEW_TOPIC, type TopicName, moveWord } from "./dictionary.ts";

/** How long the message of a move offers to take it back. */
const UNDO_MS = 7000;

export interface Move {
  wordId: string;
  /** The word as the messages name it. */
  word: string;
  /** Where the word is. The move that takes one back names no id: nothing takes it back. */
  from: TopicName & { id?: string };
  to: TopicName;
  /** What tells the API where the word goes. */
  request: MoveDictionaryWordRequest;
}

/** What the bar at the bottom says: a move that can be taken back, or one that was not saved. */
interface Message {
  move: Move;
  failed?: true;
  onAction: () => void;
}

export function useWordMoves(profileId: string) {
  const queryClient = useQueryClient();
  const queryKey = getProfilesGetDictionaryQueryKey(profileId);
  const save = useProfilesMoveDictionaryWord({
    mutation: {
      retry: 2,
      // With no network the save fails and the Learner is told; the request does not just wait.
      networkMode: "always",
      // One at a time, so that taking a move back never reaches the API before the move.
      scope: { id: `dictionary-${profileId}` },
    },
  });
  const [message, setMessage] = useState<Message>();

  useEffect(() => {
    if (!message || message.failed) return;
    const timer = setTimeout(() => setMessage(undefined), UNDO_MS);
    return () => clearTimeout(timer);
  }, [message]);

  const show = async (wordId: string, topic: TopicName) => {
    // A read on its way could bring the word as it was before.
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<profilesGetDictionaryResponse>(queryKey, (res) =>
      res?.status === 200 ? { ...res, data: moveWord(res.data, wordId, topic) } : res,
    );
  };

  /**
   * Shows the word in its new Topic and saves it there. Gives the id of the Topic that takes it back,
   * or nothing when the move was not saved: the word is then where it was.
   */
  const send = async ({ wordId, from, to, request }: Move, onFail: () => void) => {
    await show(wordId, to);
    try {
      const res = await save.mutateAsync({ profileId, wordId, data: request });
      if (res.status !== 200) throw new Error(`The move was refused: ${res.status}`);
      // Read the stored ids, but not while another move waits: the answer would not have it.
      if (!queryClient.isMutating({ mutationKey: getProfilesMoveDictionaryWordMutationKey() }))
        void queryClient.invalidateQueries({ queryKey });
      // The id the screen had is right also after a second try, when the answer may name the new
      // Topic. Only a Topic the screen added itself has none of its own.
      return from.id?.startsWith(NEW_TOPIC) ? res.data.previousTopicId : from.id;
    } catch {
      await show(wordId, from);
      onFail();
    }
  };

  /** Puts a word back where it was, with no message while it works. */
  const putBack = (back: Move) =>
    void send(back, () =>
      setMessage({
        move: back,
        failed: true,
        onAction: () => {
          setMessage(undefined);
          putBack(back);
        },
      }),
    );

  const move = (next: Move) => {
    let undone = false;
    // After «Отменить» the word is where the Learner wants it, so a failed save has nothing to say.
    const saved = send(next, () => {
      if (!undone) setMessage({ move: next, failed: true, onAction: () => move(next) });
    });
    const undo = async () => {
      undone = true;
      setMessage(undefined);
      await show(next.wordId, next.from);
      const topicId = await saved;
      if (topicId) putBack({ ...next, from: next.to, to: next.from, request: { topicId } });
    };
    setMessage({ move: next, onAction: () => void undo() });
  };

  /** Takes the message away, for the message of another change. */
  const dismiss = () => setMessage(undefined);

  return { message, move, dismiss };
}
