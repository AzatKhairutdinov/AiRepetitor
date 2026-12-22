// Starts the Workflow of the one-time jobs on data that was stored before an update.
import type { Env } from "../../shared/env.ts";
import { hasOldLessons } from "../digest/index.ts";
import { hasOldVocabulary } from "../textbook/index.ts";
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
  if (!(await hasOldLessons(env)) && !(await hasOldVocabulary(env))) return;
  lastRun = await env.ONE_TIME_JOBS.create();
}

export const lookForOneTimeJobs = throttledLook(startOneTimeJobs, "Could not start one-time jobs");
