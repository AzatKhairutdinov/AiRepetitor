/** Finding kinds of the Digest review of lessons before ADR 0044, whose versions are stored. */
export const DIGEST_KINDS = ["факт", "пропуск", "шаблон", "простой русский"] as const;

/** Finding kinds of the Textbook edit review of lessons before ADR 0045, whose versions are stored. */
export const EDIT_KINDS = [
  "добавлено",
  "слиты ракурсы",
  "дубль",
  "факт",
  "простой русский",
] as const;

/**
 * One Methodologist finding. The kinds «добавлено», «слиты ракурсы» and «дубль» are about a Textbook edit.
 * `quote` is a quote of the checked text. The rest of the proof is `sourceQuote` (a quote of the
 * source, for «факт» and «пропуск») and `absent` (the item is not in the Конспект, for «добавлено»).
 */
export interface ReviewError {
  kind: (typeof DIGEST_KINDS | typeof EDIT_KINDS)[number];
  quote: string;
  fix: string;
  sourceQuote?: string;
  absent?: boolean;
}

/** The weight of a Code Check violation that is left in a version, beside the kinds of findings. */
const CODE_VIOLATION = "codeViolation";

/** Weight of each kind of error of one flow, and of `codeViolation` (content/weights.yaml). */
export type ErrorWeights = Readonly<Record<string, number>>;

/** content/weights.yaml: a table per flow. */
export interface PlaybookWeights {
  digest: ErrorWeights;
  textbook: ErrorWeights;
}

/** The weighted error score of one version: the lower the better. */
export function errorScore(
  errors: readonly Pick<ReviewError, "kind">[],
  violationCount: number,
  weights: ErrorWeights,
): number {
  const weight = (name: string) => {
    const w = weights[name];
    if (w === undefined) throw new Error(`No error weight for «${name}»`);
    return w;
  };
  return (
    errors.reduce((sum, e) => sum + weight(e.kind), 0) + violationCount * weight(CODE_VIOLATION)
  );
}

/** content/weights.yaml as parsed; throws unless every kind of each flow has a weight. */
export function parseWeights(raw: unknown): PlaybookWeights {
  const table = (flow: string, kinds: readonly string[]): ErrorWeights => {
    const value = (raw as Record<string, unknown> | null)?.[flow];
    if (typeof value !== "object" || value === null)
      throw new Error(`weights.yaml has no «${flow}»`);
    const weights: Record<string, number> = {};
    for (const name of [...kinds, CODE_VIOLATION]) {
      const w = (value as Record<string, unknown>)[name];
      if (typeof w !== "number" || !Number.isInteger(w) || w < 0)
        throw new Error(`weights.yaml: «${flow}» «${name}» is not a whole number from 0`);
      weights[name] = w;
    }
    const unknown = Object.keys(value).filter((k) => !(k in weights));
    if (unknown.length)
      throw new Error(`weights.yaml: «${flow}» has unknown kinds ${unknown.join(", ")}`);
    return weights;
  };
  return { digest: table("digest", DIGEST_KINDS), textbook: table("textbook", EDIT_KINDS) };
}

/** A version of one Processing: the draft (round 0) or the draft after a revision round. */
export interface ReviewVersion {
  round: number;
  /** Missing in an event stored before scores existed: such a version counts as the worst. */
  score?: number | null;
  /** Only for flows that ask for acceptance. */
  accepted?: boolean;
}

/**
 * The version with the lowest score; on a tie, the later round. With `acceptedOnly`, only accepted
 * versions count, and null means there is none.
 */
export function pickBest<T extends ReviewVersion>(
  versions: readonly T[],
  options: { acceptedOnly?: boolean } = {},
): T | null {
  const worst = Number.POSITIVE_INFINITY;
  let best: T | null = null;
  for (const v of versions) {
    if (options.acceptedOnly && !v.accepted) continue;
    if (!best) {
      best = v;
      continue;
    }
    const [s, b] = [v.score ?? worst, best.score ?? worst];
    if (s < b || (s === b && v.round > best.round)) best = v;
  }
  return best;
}
