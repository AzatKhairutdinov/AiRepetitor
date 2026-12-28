// The Workflow is a thin executor: it asks a pure machine what to do next and runs each action
// as its own durable step (ADR 0004). The loop itself is in run.ts, so tests can run it in Node.
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import type { Env, ProcessingParams } from "../../shared/env.ts";
import { markOldLessons } from "../digest/index.ts";
import {
  cleanSavedWords,
  convertOldVocabulary,
  sortOldWords,
  writePartsOfSpeech,
  writeRuleTenses,
  writeVerbExamples,
  writeVerbForms,
  writeVerbTables,
} from "../textbook/index.ts";
import {
  drawWordPictures,
  forgetHelpStatements,
  redrawWordPictures,
  writeWordHelp,
} from "../workouts/index.ts";
import { runProcessing } from "./run.ts";

export class MaterialProcessing extends WorkflowEntrypoint<Env, ProcessingParams> {
  override async run(event: WorkflowEvent<ProcessingParams>, step: WorkflowStep) {
    await runProcessing(this.env, event.payload.materialId, step, event.payload.resume === true);
  }
}

/**
 * Jobs done once for each item: on data stored before an update, the form, the part of speech and
 * the verb table of each word of «Словарь», its help, the pictures of its meanings, the tenses of
 * each rule of «Учебник», the examples of the passed tenses and the one redraw of the old pictures
 * (`lookForOneTimeJobs` starts it). A Workflow, because a model call can take longer than a request
 * may work after its answer.
 * No machine: a job is a list of items, with no branches and no waits.
 */
export class OneTimeJobs extends WorkflowEntrypoint<Env> {
  override async run(_event: WorkflowEvent<unknown>, step: WorkflowStep) {
    await markOldLessons(this.env, step);
    await convertOldVocabulary(this.env, step);
    // After the move: the moved words are still in old Topics.
    await sortOldWords(this.env, step);
    // Before the help: a word that loses a field gets its texts again in the same run.
    await cleanSavedWords(this.env, step, forgetHelpStatements);
    // After the move: the moved words get their form in the same run.
    await writeVerbForms(this.env, step);
    // After the move: the moved words get their help in the same run.
    await writeWordHelp(this.env, step);
    await drawWordPictures(this.env, step);
    // After the move: the moved words are named in the same run.
    await writePartsOfSpeech(this.env, step);
    // After the parts of speech: they say which words are verbs.
    await writeVerbTables(this.env, step);
    // After the move of the old word Topics: their rules leave «Учебник».
    await writeRuleTenses(this.env, step);
    // After the tables and the tenses: they say which cards need an example.
    await writeVerbExamples(this.env, step);
    // Last: no other job waits for the redraw of the old pictures.
    await redrawWordPictures(this.env, step);
  }
}
