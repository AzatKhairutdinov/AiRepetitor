// What the app hears in a recording of «Переведите вслух» or of a reply of «Ответьте собеседнику».
// The session pays for each call, and offers a recording only when its limit still pays for it. The
// sound goes to the recognition model only: nothing stores it or writes it to a log.
import type { Env } from "../../shared/env.ts";
import { ModelUnavailable } from "../../shared/models/chat.ts";
import { speechModel } from "../../shared/models/roles.ts";
import { transcribe } from "../../shared/models/speech.ts";
import { reserveAudioCall, settleAudioCall } from "../economy/index.ts";

/** The browser stops a recording here, so a call takes the cost of this length before it starts. */
const LONGEST_SECONDS = 30;

/** The recognition of the longest recording, before it is made. */
export const hearingCall = (env: Env) => ({
  step: "recognizeSpeech" as const,
  model: speechModel(env).model,
  minutes: LONGEST_SECONDS / 60,
});

/** The heard text, or nothing when the recognition failed. */
export async function hearSpeech(
  env: Env,
  workoutId: string,
  audio: Blob,
  language: string,
): Promise<string | undefined> {
  const model = speechModel(env);
  const call = await reserveAudioCall(env, workoutId, hearingCall(env));
  if (!call) return undefined;
  try {
    const { text, seconds = LONGEST_SECONDS } = await transcribe(model, audio, language);
    await settleAudioCall(env, call.id, model.model, seconds / 60);
    return text;
  } catch (error) {
    if (!(error instanceof ModelUnavailable)) throw error;
    // A refused call costs nothing; any other one may be paid, so what it took stays.
    if (error.refused) await settleAudioCall(env, call.id, model.model, 0);
    console.error("No speech recognition for the session", workoutId, error.message);
    return undefined;
  }
}
