// Offline check of the reference set: every case is well formed, and the set covers every error kind.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  MaterialsGetDigestResponse,
  TeamGetTextbookEditResponse,
} from "../../libs/contract/src/server/api.zod.ts";
import { SECTION_ORDER, loadCases, textbookKeys, workTexts } from "./case.ts";

const root = path.join(import.meta.dirname, "../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

/** The kinds a prompt names: «`kind` — одно из: `факт`, `пропуск`.» */
function promptKinds(file: string): string[] {
  const line = /`kind` — одно из: (.+?)\.\s/.exec(read(file));
  if (!line) throw new Error(`${file} names no kinds`);
  return [...line[1]!.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);
}

const KINDS = promptKinds("content/methodologist/textbook.md");
const MAX_SENTENCE_WORDS = (parse(read("content/checks.yaml")) as { maxSentenceWords: number })
  .maxSentenceWords;

const cases = loadCases();

describe("the prompt", () => {
  it("names the kinds the set is built for", () => {
    expect(KINDS).toEqual(["добавлено", "слиты ракурсы", "дубль", "факт", "простой русский"]);
  });
});

describe("the set", () => {
  it("holds 13 to 30 cases", () => {
    expect(cases.length).toBeGreaterThanOrEqual(13);
    expect(cases.length).toBeLessThanOrEqual(30);
  });

  it("holds clean cases, to count false alarms", () => {
    expect(cases.filter((c) => c.clean).length).toBeGreaterThan(0);
  });

  it("holds an injected case for each error kind", () => {
    for (const kind of KINDS)
      expect(
        cases.some((c) => c.expected.some((e) => e.kind === kind && e.injected)),
        `no injected «${kind}»`,
      ).toBe(true);
  });

  it("holds each kind of planted error the task names", () => {
    const planted = new Set(cases.flatMap((c) => c.expected.map((e) => e.injection)));
    for (const injection of [
      "invented-example",
      "merged-angles",
      "duplicate",
      "long-sentence",
    ] as const)
      expect(planted.has(injection), injection).toBe(true);
  });

  it("gives every case its own id", () => {
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  });
});

describe.each(cases.map((c) => [c.id, c] as const))("case %s", (_id, c) => {
  it("has a valid Digest and edit", () => {
    expect(c.summary.trim()).not.toBe("");
    expect(c.language.trim()).not.toBe("");
    expect(Array.isArray(c.violations)).toBe(true);
    expect(MaterialsGetDigestResponse.safeParse(c.digest).success).toBe(true);
    if (c.previousDigest)
      expect(MaterialsGetDigestResponse.safeParse(c.previousDigest).success).toBe(true);
    expect(TeamGetTextbookEditResponse.safeParse(c.edit).success).toBe(true);
    expect(c.materialId).not.toBe("");
  });

  it("is clean exactly when it lists no expected error", () => {
    expect(c.clean).toBe(c.expected.length === 0);
  });

  it("lists only kinds that the Methodologist prompt names", () => {
    for (const e of c.expected) expect(KINDS, e.kind).toContain(e.kind);
  });

  it("finds the quote of each expected error in the edit", () => {
    for (const e of c.expected) {
      expect(e.quote.trim(), "empty quote").not.toBe("");
      expect(
        workTexts(c).some((t) => t.includes(e.quote)),
        `quote not found: ${e.quote}`,
      ).toBe(true);
    }
  });

  it("says how an error was planted if and only if it was injected", () => {
    for (const e of c.expected) expect(e.injection !== undefined, e.quote).toBe(e.injected);
  });

  it("quotes a whole long sentence for a planted long sentence", () => {
    for (const e of c.expected.filter((x) => x.injection === "long-sentence"))
      expect(e.quote.split(/\s+/).length, e.quote).toBeGreaterThan(MAX_SENTENCE_WORDS);
  });

  it("refers only to Topics and Entries that exist", () => {
    const { topics, entries } = textbookKeys(c.textbook);
    const newTopics = new Set(c.edit.createTopics.map((t) => t.ref));
    const newEntries = new Set(c.edit.createEntries.map((e) => e.ref));
    for (const s of c.textbook) expect(SECTION_ORDER).toContain(s.section);
    for (const e of c.edit.createEntries)
      expect(topics.has(e.topic) || newTopics.has(e.topic), `topic ${e.topic}`).toBe(true);
    const known = (ref: string) => entries.has(ref) || newEntries.has(ref);
    for (const ref of [
      ...c.edit.updateEntries.map((u) => u.entry),
      ...c.edit.upsertAngles.map((a) => a.entry),
      ...c.edit.removeAngles.map((a) => a.entry),
      ...c.edit.links.flatMap((l) => [l.entry, l.seeAlso]),
    ])
      expect(known(ref), `entry ${ref}`).toBe(true);
    // Entries the edit updates or whose Angles it changes must be old ones.
    for (const ref of [
      ...c.edit.updateEntries.map((u) => u.entry),
      ...c.edit.removeAngles.map((a) => a.entry),
    ])
      expect(entries.has(ref), `old entry ${ref}`).toBe(true);
  });

  it("links Entries of the Textbook by titles that exist", () => {
    const titles = new Set(c.textbook.flatMap((t) => t.entries.map((e) => e.title)));
    for (const t of c.textbook)
      for (const e of t.entries) for (const s of e.seeAlso) expect(titles.has(s), s).toBe(true);
  });
});
