// The words of a Digest by heading, the same on the lesson page and in the text the models read.

/** The heading of the verbs. The app writes it, not the model. */
const VERBS_HEADING = "Глаголы урока";

/** The heading of a word that names no group in a lesson that has groups. */
const OTHER_WORDS_HEADING = "Другие слова";

/**
 * The verbs first, then each topic in the order of its first word, the words with no group last.
 * Empty for a lesson with no groups, which shows its words as one list.
 */
export function wordGroups<W extends { group?: { verb: boolean; topic?: string } }>(
  words: readonly W[],
): { title: string; words: W[] }[] {
  if (!words.some((w) => w.group)) return [];
  const groups = new Map<string, W[]>([[VERBS_HEADING, []]]);
  for (const word of words) {
    const title = word.group?.verb
      ? VERBS_HEADING
      : word.group?.topic?.trim() || OTHER_WORDS_HEADING;
    const group = groups.get(title);
    if (group) group.push(word);
    else groups.set(title, [word]);
  }
  return [...groups]
    .sort(([a], [b]) => Number(a === OTHER_WORDS_HEADING) - Number(b === OTHER_WORDS_HEADING))
    .filter(([, list]) => list.length > 0)
    .map(([title, list]) => ({ title, words: list }));
}
