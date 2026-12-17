// content/weights.yaml: the file the Playbook generation embeds as the error weights.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { DIGEST_KINDS, EDIT_KINDS, parseWeights } from "../libs/flows/src/review.ts";

const path = join(import.meta.dirname, "../content/weights.yaml");
const text = readFileSync(path, "utf-8");
const weights = parseWeights(parse(text));

describe("content/weights.yaml", () => {
  it("gives every error kind of each flow a non-negative whole-number weight", () => {
    expect(Object.keys(weights.digest).sort()).toEqual([...DIGEST_KINDS, "codeViolation"].sort());
    expect(Object.keys(weights.textbook).sort()).toEqual([...EDIT_KINDS, "codeViolation"].sort());
    for (const w of [...Object.values(weights.digest), ...Object.values(weights.textbook)]) {
      expect(Number.isInteger(w) && w >= 0).toBe(true);
    }
  });

  it("weighs a wrong fact and a gap above a template or style error", () => {
    const d = weights.digest;
    expect(d["факт"]).toBeGreaterThan(d["шаблон"]!);
    expect(d["пропуск"]).toBeGreaterThan(d["шаблон"]!);
    expect(d["шаблон"]).toBeGreaterThan(d["простой русский"]!);
    const t = weights.textbook;
    expect(t["факт"]).toBeGreaterThan(t["простой русский"]!);
    expect(t["добавлено"]).toBeGreaterThan(t["дубль"]!);
  });

  it("gives a reason for each number, in a comment on its line", () => {
    const lines = text.split("\n").filter((l) => /^ {2}\S.*: \d+/.test(l));
    expect(lines).toHaveLength(11);
    for (const line of lines) expect(line, line).toMatch(/: \d+ # \S/);
  });
});
