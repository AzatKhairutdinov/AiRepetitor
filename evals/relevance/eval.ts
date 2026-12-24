// `mise run eval:relevance`: the Tutor's model judges each file of the five cases, with the
// instruction and the code of the app. It prints each verdict and fails on a wrong one. It calls a
// paid model, so it is manual: `check` and CI never run it. Without a DeepInfra key it stops before
// any call.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { judgeOptions, judgeText } from "../../apps/api/src/scopes/digest/index.ts";
import { embeddedPlaybook } from "../../apps/api/src/scopes/playbook/index.ts";
import { languageName } from "../../apps/api/src/scopes/profiles/index.ts";
import type { Env } from "../../apps/api/src/shared/env.ts";
import { type ChatMessage, chat } from "../../apps/api/src/shared/models/chat.ts";
import { tutorModel } from "../../apps/api/src/shared/models/roles.ts";
import { KEY_MISSING, SETTINGS_FILE, readKey } from "../methodologist/settings.ts";
import { CASES } from "./cases.ts";

const settings = path.join(import.meta.dirname, "../..", SETTINGS_FILE);
const key = readKey(existsSync(settings) ? readFileSync(settings, "utf8") : null);
if (!key) {
  console.error(KEY_MISSING);
  process.exit(1);
}

const model = tutorModel({ DEEPINFRA_API_KEY: key } as Env);
const instruction = embeddedPlaybook().file("content/tutor/relevance.md");
const call = async (messages: ChatMessage[]) => (await chat(model, messages, judgeOptions())).text;

let wrong = 0;
for (const [i, { name, files }] of CASES.entries()) {
  console.log(`${i + 1}. ${name}`);
  for (const { fileName, text, skipped } of files) {
    let verdict: string;
    let right = false;
    try {
      verdict = await judgeText(call, instruction, languageName("es"), text);
      // Only «doesNotFit» skips a file, so «unsure» means that the file is analysed.
      right = (verdict === "doesNotFit") === skipped;
    } catch (error) {
      verdict = `нет ответа (${error instanceof Error ? error.message : String(error)})`;
    }
    if (!right) wrong += 1;
    console.log(`   ${right ? "верно  " : "НЕВЕРНО"} ${fileName}: ${verdict}`);
  }
}

console.log(wrong === 0 ? "Все ответы верны." : `Неверных ответов: ${wrong}.`);
process.exitCode = wrong === 0 ? 0 : 1;
