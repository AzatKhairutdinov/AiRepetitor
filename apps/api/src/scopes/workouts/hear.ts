// What the app hears in a recording of «Переведите вслух» or of a reply of «Ответьте собеседнику».
// The session pays for each call within its cost limit. The sound goes to the recognition model only:
// nothing stores it or writes it to a log.
import type { Env } from "../../shared/env.ts";
import { ModelUnavailable } from "../../shared/models/chat.ts";
import { speechModel } from "../../shared/models/roles.ts";
import { transcribe } from "../../shared/models/speech.ts";
import { TRAINER_NO_SPEECH, TRAINER_NO_SPEECH_MONEY } from "../../shared/reasons.ts";
import { reserveAudioCall, settleAudioCall } from "../economy/index.ts";

/** The browser stops a recording here, so a call takes the cost of this length before it starts. */
const LONGEST_SECONDS = 30;

/** The heard text, or why the session uses no more voice. */
export type Hearing = { text: string } | { voiceOff: string };

export async function hearSpeech(
  env: Env,
  workoutId: string,
  audio: Blob,
  language: string,
): Promise<Hearing> {
  const model = speechModel(env);
  const call = await reserveAudioCall(env, workoutId, {
    step: "recognizeSpeech",
    model: model.model,
    minutes: LONGEST_SECONDS / 60,
  });
  if (!call) return { voiceOff: TRAINER_NO_SPEECH_MONEY };
  try {
    const { text, seconds = LONGEST_SECONDS } = await transcribe(model, audio, language);
    await settleAudioCall(env, call.id, model.model, seconds / 60);
    return { text };
  } catch (error) {
    if (!(error instanceof ModelUnavailable)) throw error;
    // A refused call costs nothing; any other one may be paid, so what it took stays.
    if (error.refused) await settleAudioCall(env, call.id, model.model, 0);
    console.error("No speech recognition for the session", workoutId, error.message);
    return { voiceOff: TRAINER_NO_SPEECH };
  }
}
