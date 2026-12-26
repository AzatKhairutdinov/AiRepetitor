// Starts the Workflow of the jobs that do a thing once for each item: on data that was stored before
// an update, on new words of «Словарь», on new rules of «Учебник» and on passed tenses with no
// example.
import type { Env } from "../../shared/env.ts";
import { hasOldLessons } from "../digest/index.ts";
import {
  hasCardsWithoutExample,
  hasOldVocabulary,
  hasRulesWithoutTenses,
  hasUncleanedWords,
  hasUnsortedWords,
  hasVerbsWithoutTable,
  hasWordsWithoutForm,
  hasWordsWithoutPartOfSpeech,
} from "../textbook/index.ts";
import { hasPicturesToDraw, hasWordsWithoutHelp } from "../workouts/index.ts";
import { runStatusEnded } from "./runs.ts";
import { throttledLook } from "./throttle.ts";

/** The run this process started last. A restart forgets it, and kills it too. */
let lastRun: WorkflowInstance | null = null;

/** A run that cannot say its status is gone. */
async function isAlive(run: WorkflowInstance): Promise<boolean> {
  try {
    return !runStatusEnded((await run.status()).status);
  } catch {
    return false;
  }
}

/** Starts a run when there is work and no run is going on. */
async function startOneTimeJobs(env: Env): Promise<void> {
  if (lastRun && (await isAlive(lastRun))) return;
  const work =
    (await hasOldLessons(env)) ||
    (await hasOldVocabulary(env)) ||
    (await hasUnsortedWords(env)) ||
    (await hasUncleanedWords(env)) ||
    (await hasWordsWithoutForm(env)) ||
    (await hasWordsWithoutHelp(env)) ||
    (await hasPicturesToDraw(env)) ||
    (await hasWordsWithoutPartOfSpeech(env)) ||
    (await hasRulesWithoutTenses(env)) ||
    (await hasCardsWithoutExample(env)) ||
    // Last: it reads the file storage.
    (await hasVerbsWithoutTable(env));
  if (!work) return;
  lastRun = await env.ONE_TIME_JOBS.create();
}

export const lookForOneTimeJobs = throttledLook(startOneTimeJobs, "Could not start one-time jobs");
