// `mise run eval:relevance`: the model of the lesson judges the files of the five cases, the files of
// a case in one request, with the instruction and the code of the app. It prints each verdict and
// fails on a wrong one. Then the same model writes the forced «конспект» of the sheet of sums, as the
// writer of the app does. Its answer must say that the sheet holds nothing about the language. The
// model is paid, so the eval is manual: `check` and CI never run it. Without an OpenAI key it stops
// before any call.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  TUTOR_MAX_TOKENS,
  acceptsNoLanguage,
  answerShape,
  digestSystemPrompt,
  judgeOptions,
  judgeTexts,
  sourcesBlock,
  wordList,
} from "../../apps/api/src/scopes/digest/index.ts";
import { embeddedPlaybook } from "../../apps/api/src/scopes/playbook/index.ts";
import { languageName } from "../../apps/api/src/scopes/profiles/index.ts";
import type { Env } from "../../apps/api/src/shared/env.ts";
import { type ChatMessage, chat } from "../../apps/api/src/shared/models/chat.ts";
import { lessonModel } from "../../apps/api/src/shared/models/roles.ts";
import { SETTINGS_FILE, readKey } from "../settings.ts";
import { CASES } from "./cases.ts";

const settings = path.join(import.meta.dirname, "../..", SETTINGS_FILE);
const local = existsSync(settings) ? readFileSync(settings, "utf8") : null;
const openaiKey = readKey(local, "OPENAI_API_KEY");
if (!openaiKey) {
  console.error(`The eval needs an OpenAI key. Set OPENAI_API_KEY=<your key> in ${SETTINGS_FILE}.`);
  process.exit(1);
}

const env = { OPENAI_API_KEY: openaiKey } as Env;
const playbook = embeddedPlaybook();
const instruction = playbook.file("content/tutor/relevance.md");
const call = async (messages: ChatMessage[]) =>
  (await chat(lessonModel(env), messages, judgeOptions())).text;

let wrong = 0;
for (const [i, { name, files }] of CASES.entries()) {
  console.log(`${i + 1}. ${name}`);
  let verdicts: string[] = [];
  let failure = "";
  try {
    const texts = files.map((f) => f.text);
    verdicts = await judgeTexts(call, instruction, languageName("es"), texts);
  } catch (error) {
    failure = `нет ответа (${error instanceof Error ? error.message : String(error)})`;
  }
  for (const [n, { fileName, skipped }] of files.entries()) {
    const verdict = verdicts[n];
    // Only «doesNotFit» skips a file, so «unsure» means that the file is analysed.
    const right = verdict !== undefined && (verdict === "doesNotFit") === skipped;
    if (!right) wrong += 1;
    console.log(`   ${right ? "верно  " : "НЕВЕРНО"} ${fileName}: ${verdict ?? failure}`);
  }
}

console.log("Лист с расчётами после «Всё равно разобрать»");
try {
  const language = languageName("es");
  const sources = CASES[0]!.files;
  const answer = await chat(
    lessonModel(env),
    [
      {
        role: "system",
        content: digestSystemPrompt({ playbook, language, languageCode: "es", forced: true }),
      },
      { role: "user", content: sourcesBlock(sources) },
    ],
    { json: answerShape.responseFormat(), maxTokens: TUTOR_MAX_TOKENS, reasoningEffort: "medium" },
  );
  const read = answerShape.read(answer.text);
  if (!read.ok) throw new Error(`Конспект не по схеме: ${read.errors.join("; ")}`);
  const reported = read.value.noLanguage === true;
  // The app takes the mark only when no word or example of the draft is in the file.
  const taken = acceptsNoLanguage(
    { ...read.value, words: wordList(read.value.lessonWords) },
    sources.map((f) => f.text),
  );
  if (!reported || !taken) wrong += 1;
  console.log(
    `   ${reported ? "верно  " : "НЕВЕРНО"} метка «по языку ничего нет»: ${reported ? "есть" : "нет"}`,
  );
  console.log(
    `   ${taken ? "верно  " : "НЕВЕРНО"} слова и примеры Конспекта в файле: ${taken ? "нет" : "есть"}`,
  );
} catch (error) {
  wrong += 1;
  console.log(`   НЕВЕРНО нет ответа (${error instanceof Error ? error.message : String(error)})`);
}

console.log(wrong === 0 ? "Все ответы верны." : `Неверных ответов: ${wrong}.`);
process.exitCode = wrong === 0 ? 0 : 1;
