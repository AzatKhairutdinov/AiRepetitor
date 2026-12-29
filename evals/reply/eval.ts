// `mise run eval:reply`: the model of the Tutor judges each reply of the cases (cases.ts), with the
// instruction, the request and the answer shape of the app. It prints each verdict and fails on a
// wrong one. It also sends the reply about the curtain with the instruction as it was before
// (reply-before.md) and prints that verdict: it tests the assumed cause of the refusal and does not
// fail the check. The model is paid, so the eval is manual: `check` and CI never run it. Without a
// DeepInfra key it stops before any call.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fill } from "../../apps/api/src/scopes/digest/index.ts";
import { embeddedPlaybook, withVariants } from "../../apps/api/src/scopes/playbook/index.ts";
import { languageName } from "../../apps/api/src/scopes/profiles/index.ts";
import {
  judgeOptions,
  replyRequest,
  replyShape,
} from "../../apps/api/src/scopes/workouts/index.ts";
import type { Env } from "../../apps/api/src/shared/env.ts";
import { chat } from "../../apps/api/src/shared/models/chat.ts";
import { tutorModel } from "../../apps/api/src/shared/models/roles.ts";
import { KEY_MISSING, SETTINGS_FILE, readKey } from "../settings.ts";
import { CASES, CURTAIN, type Case, type Reply } from "./cases.ts";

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

const INSTRUCTION = "content/tutor/reply.md";
const playbook = embeddedPlaybook();
const before = readFileSync(path.join(import.meta.dirname, "reply-before.md"), "utf8");
const instructionNow = withVariants(playbook, INSTRUCTION);
const instructionBefore = withVariants(
  { ...playbook, file: (name) => (name === INSTRUCTION ? before : playbook.file(name)) },
  INSTRUCTION,
);

/** Whether the model calls the written reply fitting. Throws when it gives no verdict. */
async function judge(instruction: string, asked: Case, { text }: Reply): Promise<boolean> {
  const answer = await chat(
    model,
    [
      { role: "system", content: fill(instruction, languageName(asked.language)) },
      { role: "user", content: replyRequest(asked, { text, spoken: false }) },
    ],
    judgeOptions(replyShape),
  );
  const read = replyShape.read(answer.text);
  if (!read.ok) throw new Error(read.errors.join("; "));
  return read.value.right;
}

/** The verdict in words; why there is none when the call fails. */
async function verdict(instruction: string, asked: Case, reply: Reply) {
  try {
    const fits = await judge(instruction, asked, reply);
    return { fits, words: fits ? "подходит" : "не подходит" };
  } catch (error) {
    return { words: `нет ответа (${error instanceof Error ? error.message : String(error)})` };
  }
}

console.log(`The Tutor's model: ${model.model}`);
let wrong = 0;
for (const asked of CASES) {
  console.log(`\n${asked.language}: ${asked.question}`);
  for (const reply of asked.replies) {
    const { fits, words } = await verdict(instructionNow, asked, reply);
    if (fits !== reply.fits) wrong += 1;
    const mark = fits === reply.fits ? "верно  " : "НЕВЕРНО";
    console.log(`   ${mark} ${reply.name}: «${reply.text}» — ${words}`);
  }
}

const curtain = CASES.find((c) => c.replies.includes(CURTAIN))!;
const old = await verdict(instructionBefore, curtain, CURTAIN);
console.log(`\nС прежней инструкцией, «${CURTAIN.text}»: ${old.words}`);

console.log(wrong === 0 ? "\nВсе ответы верны." : `\nНеверных ответов: ${wrong}.`);
process.exitCode = wrong === 0 ? 0 : 1;
