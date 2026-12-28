// `mise run eval:norm-price [lessons]`: what the check by the language norm (ADR 0064) adds to the
// price of a lesson with each of its two models, and which models fix the two examples of the
// request (cases.ts). It reads the newest daily copy of production in `BACKUP_DIR`, by default
// ~/Backups/airepetitor, and unpacks only its database into a scratch folder that it removes. It
// writes no data of the app and no lesson text. The models are paid, so it runs by hand.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  NORM_CHECK_MODELS,
  normRequest,
  readDigest,
  readNormAnswer,
  withNormFixes,
} from "../../apps/api/src/scopes/digest/index.ts";
import { costMicroUsd } from "../../apps/api/src/scopes/economy/index.ts";
import { embeddedPlaybook } from "../../apps/api/src/scopes/playbook/index.ts";
import { languageName } from "../../apps/api/src/scopes/profiles/index.ts";
import type { Env } from "../../apps/api/src/shared/env.ts";
import { chat } from "../../apps/api/src/shared/models/chat.ts";
import type { LanguageCode } from "../../libs/contract/src/server/api.schemas.ts";
import { SETTINGS_FILE, readKey } from "../settings.ts";
import { CASES } from "./cases.ts";

/** Lessons checked when the command line names no number: each one is paid for twice. */
const DEFAULT_LESSONS = 5;
const COPY = /^airepetitor-\d{4}-.*\.tar\.gz$/;
/** The folder of the database in a copy. */
const DATABASE = "backup/data/v3/d1";

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

type Draft = Parameters<typeof withNormFixes>[0];

interface Lesson {
  language: LanguageCode;
  draft: Draft;
}

/** The newest lessons of the database, without the retellings, which the app does not check. */
function readLessons(file: string, limit: number): Lesson[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db
      .prepare(
        `select m.id as id, p.language as language, d.digest as digest from material_digest d
         join material m on m.id = d.material_id join profile p on p.id = m.profile_id
         order by m.created_at desc`,
      )
      .all() as { id: string; language: LanguageCode; digest: string }[];
    // The words of a lesson as its writer gave them: the saved Digest holds only a part of each.
    const words = db.prepare(
      `select w.word, w.translation, w.article, w.preposition, w.example, w.form
       from dictionary_word w join dictionary_word_source s on s.word_id = w.id
       where s.material_id = ?`,
    );
    return rows
      .map((row) => ({ ...row, digest: readDigest(row.digest) }))
      .filter(({ digest }) => !digest.blocks.some((b) => b.view?.kind === "lines"))
      .slice(0, limit)
      .map(({ id, language, digest }) => {
        const lessonWords = words
          .all(id)
          .map((word) =>
            Object.fromEntries(Object.entries(word).filter(([, value]) => value !== null)),
          ) as unknown as Draft["lessonWords"];
        return { language, draft: { ...digest, lessonWords, knownWords: [] } };
      });
  } finally {
    db.close();
  }
}

/** The lessons of the newest copy. The scratch folder is gone before any model is called. */
function lessonsOfCopy(limit: number): Lesson[] {
  const folder = process.env.BACKUP_DIR || path.join(homedir(), "Backups/airepetitor");
  const copy = existsSync(folder)
    ? readdirSync(folder)
        .filter((name) => COPY.test(name))
        .sort()
        .at(-1)
    : undefined;
  if (!copy) stop(`Нет копии airepetitor-<время>.tar.gz в папке ${folder}.`);
  const scratch = mkdtempSync(path.join(tmpdir(), "norm-price-"));
  try {
    execFileSync("tar", ["-xzf", path.join(folder, copy), "-C", scratch, DATABASE]);
    const lessons = readdirSync(path.join(scratch, DATABASE), { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".sqlite"))
      .map((name) => path.join(scratch, DATABASE, name))
      .find((file) => {
        const db = new DatabaseSync(file, { readOnly: true });
        try {
          return !!db.prepare("select 1 from sqlite_master where name = 'material_digest'").get();
        } finally {
          db.close();
        }
      });
    if (!lessons) stop(`В копии ${copy} нет базы приложения.`);
    console.log(`Копия: ${copy}`);
    return readLessons(lessons, limit);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

const settings = path.join(import.meta.dirname, "../..", SETTINGS_FILE);
const local = existsSync(settings) ? readFileSync(settings, "utf8") : null;
const env = {
  OPENAI_API_KEY: readKey(local, "OPENAI_API_KEY") ?? undefined,
  DEEPINFRA_API_KEY: readKey(local, "DEEPINFRA_API_KEY") ?? undefined,
} as Env;
if (!env.OPENAI_API_KEY || !env.DEEPINFRA_API_KEY)
  stop(`Нужны оба ключа: OPENAI_API_KEY и DEEPINFRA_API_KEY в ${SETTINGS_FILE}.`);
const limit = Number(process.argv[2] ?? DEFAULT_LESSONS);
if (!Number.isInteger(limit) || limit < 1) stop("Число уроков — целое число от 1.");

const playbook = embeddedPlaybook();
const lessons = lessonsOfCopy(limit);
if (!lessons.length) stop("В копии нет уроков для проверки.");

/** One check, as the app sends it: its price and what it changed; nothing when the call fails. */
async function check(name: keyof typeof NORM_CHECK_MODELS, { language, draft }: Lesson) {
  const model = NORM_CHECK_MODELS[name](env);
  const { messages, options } = normRequest(playbook, languageName(language), draft);
  try {
    const result = await chat(model, messages, options);
    const price = costMicroUsd(model.model, result.inputTokens, result.outputTokens, result);
    return { price, answer: readNormAnswer(result.text) };
  } catch (error) {
    console.error(`   нет ответа: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

const usd = (microUsd: number) => `$${(microUsd / 1_000_000).toFixed(4)}`;

for (const name of Object.keys(NORM_CHECK_MODELS) as (keyof typeof NORM_CHECK_MODELS)[]) {
  console.log(`\n${name} (${NORM_CHECK_MODELS[name](env).model})`);
  const prices: number[] = [];
  for (const lesson of lessons) {
    const checked = await check(name, lesson);
    if (checked) prices.push(checked.price);
  }
  console.log(
    prices.length
      ? `   добавка к цене урока: ${usd(prices.reduce((sum, p) => sum + p, 0) / prices.length)} (в среднем по урокам: ${prices.length})`
      : "   добавка к цене урока: неизвестна, модель не ответила",
  );
  let fixes = 0;
  for (const example of CASES) {
    const checked = await check(name, { language: "es", draft: example.draft });
    const fixed =
      !!checked?.answer &&
      example.fixed(withNormFixes(example.draft, checked.answer, playbook.checks, () => false));
    if (fixed) fixes += 1;
    console.log(`   ${fixed ? "исправлено   " : "НЕ исправлено"} ${example.name}`);
  }
  console.log(`   оба примера запроса: ${fixes === CASES.length ? "исправляет" : "НЕ исправляет"}`);
}
