// The Workflow is a thin executor: it asks a pure machine what to do next and runs each action
// as its own durable step (ADR 0004). The loop itself is in run.ts, so tests can run it in Node.
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import type { Env, ProcessingParams } from "../../shared/env.ts";
import { markOldLessons } from "../digest/index.ts";
import { convertOldVocabulary } from "../textbook/index.ts";
import { runProcessing } from "./run.ts";

export class MaterialProcessing extends WorkflowEntrypoint<Env, ProcessingParams> {
  override async run(event: WorkflowEvent<ProcessingParams>, step: WorkflowStep) {
    await runProcessing(this.env, event.payload.materialId, step, event.payload.resume === true);
  }
}

/**
 * Jobs on data stored before an update, each done once for each item (`lookForOneTimeJobs` starts
 * it). A Workflow, because a model call can take longer than a request may work after its answer.
 * No machine: a job is a list of items, with no branches and no waits.
 */
export class OneTimeJobs extends WorkflowEntrypoint<Env> {
  override async run(_event: WorkflowEvent<unknown>, step: WorkflowStep) {
    await markOldLessons(this.env, step);
    await convertOldVocabulary(this.env, step);
  }
}
