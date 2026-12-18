// The comparison of two sets of rules (the old Edition and the new one): what the Methodologist
// writes to the Tutor is counted three ways, one line goes into the report for each Edition, and
// the lines are compared. A run that could not be made gets the line «не прогнано» with its reason,
// never a number.
import type { Playbook } from "../../apps/api/src/scopes/playbook/index.ts";
import { plainRussianViolations } from "../../apps/api/src/shared/structured.ts";
import type { CaseResult } from "./metrics.ts";

/** The kind of finding that says the Russian of a text is not plain. */
const PLAIN_RUSSIAN_KIND = "простой русский";

/** Where the eval saves the lines of the runs. `.reports/` is ignored by git. */
export const RULES_FILE = ".reports/methodologist-rules.json";

/** What a run counts. All three should stay low; the English words must be none. */
export interface RulesCounts {
  /** Violations that the code check of the Edition finds in the Russian text of the Methodologist. */
  violations: number;
  /** Findings of the kind «простой русский». */
  plainRussian: number;
  /** Words in Latin letters in the Russian text of the Methodologist, outside quotation marks. */
  englishWords: number;
  /** The Materials the counts are over. */
  materials: number;
}

/** A pair of quotation marks of a Russian text: «…», "…", “…” and „…“. */
const QUOTED = /«[^»]*»|"[^"]*"|“[^”]*”|„[^“”]*[“”]/g;
const LATIN_WORD = /\p{Script=Latin}+(?:['’-]\p{Script=Latin}+)*/gu;

/** The words in Latin letters that stand outside quotation marks. Examples in the learned language stand in quotes. */
export const wordsOutsideQuotes = (text: string): string[] =>
  text.replace(QUOTED, " ").match(LATIN_WORD) ?? [];

/** Counts the three measures over the results of one run, with the code check of the Edition it ran on. */
export function countRules(results: CaseResult[], checks: Playbook["checks"]): RulesCounts {
  const fixes = results.flatMap((r) => r.fixes ?? []);
  return {
    // The text of the Methodologist is Russian, so none of it is a target text.
    violations: plainRussianViolations(
      fixes.map((text) => ({ text, target: false })),
      checks,
    ).length,
    plainRussian: results
      .flatMap((r) => r.findings)
      .filter((finding) => finding.kind === PLAIN_RUSSIAN_KIND).length,
    englishWords: fixes.flatMap(wordsOutsideQuotes).length,
    materials: results.length,
  };
}

/** One line of the report: a run, or the reason it was not made. */
export type RulesEntry =
  | {
      status: "run";
      /** What the operator asked for, as `describeChoice` words it. */
      choice: string;
      revision: number | null;
      edition: string;
      counts: RulesCounts;
    }
  | { status: "not run"; choice: string; reason: string };

interface RulesFile {
  entries: RulesEntry[];
}

/** The file as saved; a missing or unreadable file is an empty report. */
export function readRulesFile(source: string | null): RulesFile {
  try {
    const parsed: unknown = JSON.parse(source ?? "");
    const entries = (parsed as RulesFile | null)?.entries;
    return { entries: Array.isArray(entries) ? entries : [] };
  } catch {
    return { entries: [] };
  }
}

/**
 * The file with the entry added. A run replaces the earlier run of the same Edition, and a failed
 * attempt of the same choice; a «не прогнано» replaces the earlier one of the same choice.
 */
export function addEntry(file: RulesFile, entry: RulesEntry): RulesFile {
  const kept = file.entries.filter((e) => {
    if (entry.status === "run")
      return e.status === "run" ? e.edition !== entry.edition : e.choice !== entry.choice;
    return !(e.status === "not run" && e.choice === entry.choice);
  });
  return { entries: [...kept, entry] };
}

/** The line of one entry, in Russian as the rest of this part of the report. */
export function formatEntry(entry: RulesEntry): string {
  if (entry.status === "not run") return `Правила (${entry.choice}): не прогнано. ${entry.reason}`;
  const { counts } = entry;
  const revision = entry.revision === null ? "нет" : String(entry.revision);
  return [
    `Правила: ревизия ${revision}, Редакция ${entry.edition}.`,
    `Нарушений проверок кода: ${counts.violations}.`,
    `Замечаний «${PLAIN_RUSSIAN_KIND}»: ${counts.plainRussian}.`,
    `Английских слов вне кавычек: ${counts.englishWords}.`,
    `Материалов: ${counts.materials}.`,
  ].join(" ");
}

/**
 * Why the new rules are worse than the old ones; an empty list when they are not. The new rules must
 * not give more violations or findings, and no English words outside quotes.
 */
export function worseThan(old: RulesCounts, now: RulesCounts): string[] {
  const reasons: string[] = [];
  if (now.violations > old.violations)
    reasons.push(`нарушений проверок кода больше: ${now.violations} против ${old.violations}`);
  if (now.plainRussian > old.plainRussian)
    reasons.push(
      `замечаний «${PLAIN_RUSSIAN_KIND}» больше: ${now.plainRussian} против ${old.plainRussian}`,
    );
  if (now.englishWords > 0)
    reasons.push(`английских слов вне кавычек: ${now.englishWords}, а должно быть 0`);
  return reasons;
}

/**
 * The lines of the report, the verdict after them. The old rules are the run with the lowest
 * revision (an Edition that is no revision comes first), the new rules the one with the highest.
 */
export function formatRulesReport(file: RulesFile): string {
  const lines = file.entries.map(formatEntry);
  const runs = file.entries
    .filter((e): e is Extract<RulesEntry, { status: "run" }> => e.status === "run")
    .map((e, order) => ({ e, order }))
    .sort((a, b) => (a.e.revision ?? 0) - (b.e.revision ?? 0) || a.order - b.order)
    .map(({ e }) => e);
  const [old, now] = [runs[0], runs.at(-1)];
  if (!old || !now || old === now) {
    lines.push("Сравнения нет: для него нужны два прогона на разных Редакциях.");
    return lines.join("\n");
  }
  const reasons = worseThan(old.counts, now.counts);
  lines.push(
    reasons.length === 0
      ? "Новые правила не хуже прежних."
      : `Новые правила хуже прежних: ${reasons.join("; ")}.`,
  );
  return lines.join("\n");
}
