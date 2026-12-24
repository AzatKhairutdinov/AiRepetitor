// The run of the word set of «Словарь» (ADR 0031): each lesson goes to the Tutor with the request
// the app sends, and every word whose Topic is not accepted is listed. It calls a paid model, so a
// person runs it: `mise run eval:dictionary-topics`.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { TUTOR_MAX_TOKENS } from "../../apps/api/src/scopes/digest/index.ts";
import { embeddedPlaybook } from "../../apps/api/src/scopes/playbook/index.ts";
import { languageName } from "../../apps/api/src/scopes/profiles/index.ts";
import {
  buildView,
  editShape,
  sectionTitles,
  writePrompt,
} from "../../apps/api/src/scopes/textbook/index.ts";
import type { Env } from "../../apps/api/src/shared/env.ts";
import { chat } from "../../apps/api/src/shared/models/chat.ts";
import { tutorModel } from "../../apps/api/src/shared/models/roles.ts";
import { KEY_MISSING, SETTINGS_FILE, readKey } from "../methodologist/settings.ts";
import { mismatches } from "./mismatches.ts";
import { LESSONS, type Lesson } from "./words.ts";

const file = path.join(import.meta.dirname, "../..", SETTINGS_FILE);
const settings = existsSync(file) ? readFileSync(file, "utf8") : null;
const key = readKey(settings);
if (!key) {
  console.error(KEY_MISSING);
  process.exit(1);
}
const model = tutorModel({
  DEEPINFRA_API_KEY: key,
  TUTOR_BASE_URL: readKey(settings, "TUTOR_BASE_URL") ?? undefined,
  TUTOR_MODEL: readKey(settings, "TUTOR_MODEL") ?? undefined,
} as Env);
const playbook = embeddedPlaybook();

/** The Tutor's words for a lesson that goes into an empty Textbook. */
async function ask({ language, about, words }: Lesson) {
  const prompt = writePrompt(
    {
      playbook,
      language: languageName(language),
      view: buildView({ topics: [], entries: [], angles: [], links: [], sources: [] }),
      titles: sectionTitles(playbook),
      materialId: "word-set",
      digest: {
        about,
        map: [],
        blocks: [],
        mistakes: [],
        words: words.map(([word, translation]) => ({ word, translation })),
      },
      previous: null,
    },
    [],
  );
  const answer = await chat(
    model,
    [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user },
    ],
    { json: editShape.responseFormat(), maxTokens: TUTOR_MAX_TOKENS },
  );
  const read = editShape.read(answer.text);
  if (!read.ok) throw new Error(read.errors.join("; "));
  return read.value.dictionaryWords;
}

console.log(`The Tutor's model: ${model.model}`);
// One lesson with no answer does not stop the others.
for (const lesson of LESSONS) {
  try {
    const found = mismatches(lesson, await ask(lesson));
    console.log(`\n${lesson.language}: ${found.length} of ${lesson.words.length} words differ`);
    for (const line of found) console.log(`  ${line}`);
  } catch (error) {
    console.error(`\n${lesson.language}: no answer from the Tutor`, error);
    process.exitCode = 1;
  }
}
