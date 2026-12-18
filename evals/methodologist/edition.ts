// The rules the eval runs on: an Edition read from the local D1 file of the API, read-only. The
// current revision of the text standards is the default; a revision by number or an older Edition by
// its hash can be asked for. There is no fallback to the files built into this code: without the D1
// file, or without the rows, the eval stops with a message (ADR 0022).
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import {
  type Playbook,
  type StoredEdition,
  type StoredStandards,
  revisionPlaybook,
  storedPlaybook,
} from "../../apps/api/src/scopes/playbook/index.ts";
import { D1_DIRECTORY, D1_FILE_SETTING, SETTINGS_FILE } from "./settings.ts";

/** Which rules to run on: the current revision when both are missing. */
interface EditionChoice {
  revision?: number;
  edition?: string;
}

/** The rules of a run: the Playbook that builds the prompts, and the revision and the Edition the report shows. */
interface Rules {
  playbook: Playbook;
  /** Null for an Edition that is no revision of the text standards, such as one from before them. */
  revision: number | null;
  edition: string;
}

const EDITION_HASH = /^[0-9a-f]{64}$/;

/** What the operator typed, as a choice; fails with a message that says how to type it. */
export function parseChoice(args: readonly string[]): EditionChoice {
  const choice: EditionChoice = {};
  for (let i = 0; i < args.length; i++) {
    const [key, inline] = args[i]!.split(/=(.*)/s, 2);
    if (key !== "--revision" && key !== "--edition")
      throw new Error(`Unknown argument ${args[i]}. Use --revision <N> or --edition <hash>.`);
    const value = inline ?? args[++i];
    if (key === "--revision") {
      if (!/^[1-9]\d*$/.test(value ?? ""))
        throw new Error("--revision needs the number of a revision, such as --revision 2.");
      choice.revision = Number(value);
    } else {
      if (!EDITION_HASH.test(value ?? ""))
        throw new Error("--edition needs the hash of an Edition: 64 characters of 0-9 and a-f.");
      choice.edition = value;
    }
  }
  if (choice.revision !== undefined && choice.edition !== undefined)
    throw new Error("Give --revision or --edition, not both.");
  return choice;
}

/** The choice in words, for the report. */
export const describeChoice = (choice: EditionChoice): string =>
  choice.revision !== undefined
    ? `revision ${choice.revision}`
    : choice.edition !== undefined
      ? `Edition ${choice.edition}`
      : "current revision";

export const D1_MISSING = (reason: string) =>
  `The eval reads its rules from the local D1 file of the API, and ${reason}. Start the API once with mise run dev, or set ${D1_FILE_SETTING}=<path of the D1 file> in ${SETTINGS_FILE}. The eval does not fall back to the files built into the code.`;

/**
 * The D1 file: the one of the setting, or the only `.sqlite` file that `wrangler dev` keeps in its
 * state folder. Paths are from the repository root. A string is the reason there is no file.
 */
export function locateDatabase(root: string, setting: string | null): { file: string } | string {
  if (setting) {
    const file = path.resolve(root, setting);
    return existsSync(file) ? { file } : `the file ${setting} does not exist`;
  }
  const directory = path.join(root, D1_DIRECTORY);
  const files = existsSync(directory)
    ? readdirSync(directory).filter((name) => name.endsWith(".sqlite"))
    : [];
  if (files.length === 1) return { file: path.join(directory, files[0]!) };
  return files.length === 0
    ? `there is no D1 file in ${D1_DIRECTORY}`
    : `${D1_DIRECTORY} holds ${files.length} D1 files, so the eval cannot tell which one is meant`;
}

const text = (row: Record<string, SQLOutputValue>, column: string): string => {
  const value = row[column];
  if (typeof value !== "string")
    throw new Error(`The D1 file has no text in the column ${column}.`);
  return value;
};

const standardsOf = (row: Record<string, SQLOutputValue>): StoredStandards => {
  const revision = row.revision;
  if (typeof revision !== "number") throw new Error("A revision of the D1 file has no number.");
  return {
    revision,
    blocks: text(row, "blocks"),
    replyPacks: text(row, "reply_packs"),
    learnedPacks: text(row, "learned_packs"),
    assignments: text(row, "assignments"),
    stopWords: text(row, "stop_words"),
  };
};

const hasTable = (db: DatabaseSync, name: string) =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !==
  undefined;

/** The Edition the choice names, read from the D1 file without a write. Fails with a message when it is not there. */
export async function readRules(file: string, choice: EditionChoice): Promise<Rules> {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    if (!hasTable(db, "playbook_standards"))
      throw new Error(
        `${file} has no table playbook_standards: apply the migrations (mise run db:migrate) and start the API once.`,
      );
    const rows = db
      .prepare("SELECT * FROM playbook_standards ORDER BY revision")
      .all()
      .map(standardsOf);
    const newest = rows.at(-1);
    if (!newest)
      throw new Error(
        `${file} has no revision of the text standards yet. Start the API once: its first read writes revision 1.`,
      );

    if (choice.edition !== undefined) {
      // A revision makes an Edition; the revision number is shown when the hash names one.
      let revision: number | null = null;
      let made: Playbook | null = null;
      for (const row of rows) {
        const playbook = await revisionPlaybook(row);
        if (playbook.edition === choice.edition) {
          revision = row.revision;
          made = playbook;
        }
      }
      // An Edition that a Processing fixed is read as stored, with its own files.
      const stored = hasTable(db, "playbook_edition")
        ? (db.prepare("SELECT * FROM playbook_edition WHERE edition = ?").get(choice.edition) as
            | Record<string, SQLOutputValue>
            | undefined)
        : undefined;
      if (stored) {
        const row: StoredEdition = {
          edition: text(stored, "edition"),
          files: text(stored, "files"),
          checks: text(stored, "checks"),
        };
        return { playbook: storedPlaybook(row), revision, edition: row.edition };
      }
      if (made) return { playbook: made, revision, edition: made.edition };
      throw new Error(
        `${file} has no Edition ${choice.edition}: it is neither stored by a Processing nor made by a revision.`,
      );
    }

    const row =
      choice.revision === undefined ? newest : rows.find((r) => r.revision === choice.revision);
    if (!row)
      throw new Error(
        `${file} has no revision ${choice.revision}. It has ${rows.map((r) => r.revision).join(", ")}.`,
      );
    const playbook = await revisionPlaybook(row);
    return { playbook, revision: row.revision, edition: playbook.edition };
  } finally {
    db.close();
  }
}
