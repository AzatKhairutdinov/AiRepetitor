// Offline check of the rules of the eval: they are read from a D1 file, read-only, and give the same
// prompts as the live work. The test makes its own D1 file in a temporary folder: no key, no real data.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { embeddedPlaybook } from "../../apps/api/src/scopes/playbook/index.ts";
import { type MethodologistCase, loadCases } from "./case.ts";
import { D1_MISSING, describeChoice, locateDatabase, parseChoice, readRules } from "./edition.ts";
import { caseMessages } from "./methodologist.ts";
import { D1_DIRECTORY } from "./settings.ts";

const embedded = embeddedPlaybook();
const digestCase = loadCases().find((c) => c.type === "digest") as MethodologistCase;
const systemOf = (rules: { playbook: Parameters<typeof caseMessages>[1] }) =>
  caseMessages(digestCase, rules.playbook)[0]!.content;

/** The standards of the repository files: what revision 1 holds. */
function seed() {
  const text = (p: string) => embedded.file(p);
  const config = JSON.parse(text("content/standards.json"));
  return {
    blocks: {
      base: text("content/standards/base.md"),
      revise: text("content/standards/revise.md"),
      strict: text("content/standards/strict.md"),
    },
    replyPacks: config.replyPacks.map((p: { code: string }) => ({
      ...p,
      text: text(`content/standards/reply/${p.code}.md`),
    })),
    learnedPacks: config.learnedPacks.map((p: { code: string }) => ({
      ...p,
      text: text(`content/standards/learned/${p.code}.md`),
    })),
    assignments: config.assignments,
    stopWords: config.stopWords as string[],
  };
}

const OLD_RULES = "ПРЕЖНИЕ ПРАВИЛА РУССКОГО";
const NEW_BASE = "НОВАЯ БАЗА ПРАВИЛ";
const NEW_STOP_WORD = "стопслово";
/** The files that the Methodologist reads for a Digest. */
const OLD_EDITION_PATHS = [
  "GLOSSARY.md",
  "content/templates/digest.md",
  "content/methodologist/digest.md",
];

let folder: string;
let file: string;

function makeDatabase(target: string, withTables = true) {
  const db = new DatabaseSync(target);
  if (withTables) {
    db.exec(`
      CREATE TABLE playbook_standards (
        revision integer PRIMARY KEY NOT NULL, blocks text NOT NULL, reply_packs text NOT NULL,
        learned_packs text NOT NULL, assignments text NOT NULL, stop_words text NOT NULL,
        created_at integer, created_by text
      );
      CREATE TABLE playbook_edition (
        edition text PRIMARY KEY NOT NULL, files text NOT NULL, checks text DEFAULT 'null' NOT NULL,
        created_at integer
      );
    `);
  }
  return db;
}

function insertRevision(db: DatabaseSync, revision: number, s: ReturnType<typeof seed>) {
  db.prepare(
    "INSERT INTO playbook_standards (revision, blocks, reply_packs, learned_packs, assignments, stop_words) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(
    revision,
    JSON.stringify(s.blocks),
    JSON.stringify(s.replyPacks),
    JSON.stringify(s.learnedPacks),
    JSON.stringify(s.assignments),
    JSON.stringify(s.stopWords),
  );
}

/** An Edition from before the text standards: no standards.json, the old Russian rules file. */
const OLD_EDITION = "0".repeat(63) + "1";
function insertOldEdition(db: DatabaseSync) {
  const files = Object.fromEntries(OLD_EDITION_PATHS.map((p) => [p, embedded.file(p)]));
  files["content/plain-russian.md"] = OLD_RULES;
  db.prepare("INSERT INTO playbook_edition (edition, files, checks) VALUES (?, ?, ?)").run(
    OLD_EDITION,
    JSON.stringify(files),
    JSON.stringify({ ...embedded.checks, stopWords: undefined }),
  );
}

beforeAll(() => {
  folder = mkdtempSync(path.join(tmpdir(), "eval-edition-"));
  file = path.join(folder, "db.sqlite");
  const db = makeDatabase(file);
  const first = seed();
  insertRevision(db, 1, first);
  insertRevision(db, 2, {
    ...first,
    blocks: { ...first.blocks, base: `${first.blocks.base}\n${NEW_BASE}` },
    stopWords: [NEW_STOP_WORD],
  });
  insertOldEdition(db);
  db.close();
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("parseChoice", () => {
  it("takes the current revision when there is no key", () => {
    expect(parseChoice([])).toEqual({});
    expect(describeChoice({})).toBe("current revision");
  });

  it("reads the number of a revision, with a space or an equals sign", () => {
    expect(parseChoice(["--revision", "3"])).toEqual({ revision: 3 });
    expect(parseChoice(["--revision=12"])).toEqual({ revision: 12 });
    expect(describeChoice({ revision: 3 })).toBe("revision 3");
  });

  it("reads the hash of an Edition", () => {
    const hash = "a".repeat(64);
    expect(parseChoice(["--edition", hash])).toEqual({ edition: hash });
    expect(describeChoice({ edition: hash })).toBe(`Edition ${hash}`);
  });

  it("fails with a message on a wrong number, a wrong hash, both keys and an unknown key", () => {
    expect(() => parseChoice(["--revision", "0"])).toThrow("--revision needs the number");
    expect(() => parseChoice(["--revision"])).toThrow("--revision needs the number");
    expect(() => parseChoice(["--edition", "abc"])).toThrow("--edition needs the hash");
    expect(() => parseChoice(["--revision", "1", "--edition", "a".repeat(64)])).toThrow("not both");
    expect(() => parseChoice(["--fast"])).toThrow("Unknown argument --fast");
  });
});

describe("locateDatabase", () => {
  it("takes the file of the setting, from the repository root", () => {
    expect(locateDatabase(folder, "db.sqlite")).toEqual({ file });
    expect(locateDatabase("/elsewhere", file)).toEqual({ file });
  });

  it("gives the reason when the file of the setting is not there", () => {
    expect(locateDatabase(folder, "nope.sqlite")).toBe("the file nope.sqlite does not exist");
  });

  it("takes the only file of the folder of wrangler, and refuses none or two", () => {
    const root = mkdtempSync(path.join(tmpdir(), "eval-root-"));
    try {
      expect(locateDatabase(root, null)).toBe(`there is no D1 file in ${D1_DIRECTORY}`);
      const directory = path.join(root, D1_DIRECTORY);
      mkdirSync(directory, { recursive: true });
      writeFileSync(path.join(directory, "a.sqlite"), "");
      writeFileSync(path.join(directory, "a.sqlite-wal"), "");
      expect(locateDatabase(root, null)).toEqual({ file: path.join(directory, "a.sqlite") });
      writeFileSync(path.join(directory, "b.sqlite"), "");
      expect(locateDatabase(root, null)).toMatch(/holds 2 D1 files/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("tells the operator what to do, and that the files are not a fallback", () => {
    expect(D1_MISSING("x")).toContain("does not fall back to the files built into the code");
    expect(D1_MISSING("x")).toContain("EVAL_D1_FILE");
  });
});

describe("readRules", () => {
  it("uses the current revision by default, and builds the prompts of the live work from it", async () => {
    const rules = await readRules(file, {});
    expect(rules.revision).toBe(2);
    expect(rules.edition).toBe(rules.playbook.edition);
    expect(rules.edition).not.toBe(embedded.edition);
    expect(systemOf(rules)).toContain(NEW_BASE);
    expect(rules.playbook.checks.stopWords).toEqual([NEW_STOP_WORD]);
  });

  it("picks a revision by its number; revision 1 is the built-in Edition", async () => {
    const rules = await readRules(file, { revision: 1 });
    expect(rules.revision).toBe(1);
    expect(rules.edition).toBe(embedded.edition);
    expect(systemOf(rules)).not.toContain(NEW_BASE);
    expect(caseMessages(digestCase, rules.playbook)).toEqual(caseMessages(digestCase, embedded));
  });

  it("fails and names the revisions there are when the revision is not there", async () => {
    await expect(readRules(file, { revision: 9 })).rejects.toThrow("no revision 9. It has 1, 2.");
  });

  it("picks an older Edition by its hash, with its old Russian rules file and no stop words", async () => {
    const rules = await readRules(file, { edition: OLD_EDITION });
    expect(rules.revision).toBeNull();
    expect(rules.edition).toBe(OLD_EDITION);
    expect(systemOf(rules)).toContain(OLD_RULES);
    expect(systemOf(rules)).not.toContain(NEW_BASE);
    expect(rules.playbook.checks.stopWords).toEqual([]);
  });

  it("shows the revision number when the hash is the Edition that a revision makes", async () => {
    const current = await readRules(file, {});
    const rules = await readRules(file, { edition: current.edition });
    expect(rules.revision).toBe(2);
    expect(rules.edition).toBe(current.edition);
    expect(systemOf(rules)).toContain(NEW_BASE);
  });

  it("fails when no stored Edition and no revision has the hash", async () => {
    await expect(readRules(file, { edition: "f".repeat(64) })).rejects.toThrow("has no Edition");
  });

  it("fails, and does not use the built-in files, when the table of the revisions is missing or empty", async () => {
    const bare = path.join(folder, "bare.sqlite");
    makeDatabase(bare, false).close();
    await expect(readRules(bare, {})).rejects.toThrow("has no table playbook_standards");
    const empty = path.join(folder, "empty.sqlite");
    makeDatabase(empty).close();
    await expect(readRules(empty, {})).rejects.toThrow("has no revision of the text standards yet");
  });
});
