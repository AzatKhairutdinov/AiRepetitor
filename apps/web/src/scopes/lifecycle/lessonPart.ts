import { wordGroups } from "@airepetitor/formats/words";
import type {
  Digest,
  DigestBlock,
  DigestWord,
  LanguageCode,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import {
  type Block,
  type Show,
  asWritten,
  bullets,
  examples,
  grey,
  keep,
  label,
  line,
  paragraph,
  show,
  table,
  view,
  word,
} from "./sheet.ts";

/** A Topic of a lesson, with the same texts as the page shows in each form of a lesson. */
function topic(block: DigestBlock, views: boolean, retelling: boolean, inScript: Show): Block[] {
  const name: Block = { text: block.title, style: "topic" };
  // An older lesson shows its rules on the page, so they stand with the examples.
  if (!views)
    return [
      keep([
        name,
        ...block.rules.map((rule) => paragraph(rule)),
        ...(block.table ? [table(block.table, inScript, asWritten)] : []),
        ...examples(block.examples, inScript),
      ]),
    ];
  const { view: rule } = block;
  // The examples of a `simple` table are its rows. A retelling shows them in its forks too.
  const listed = !retelling && rule?.kind === "simple" && rule.table ? [] : block.examples;
  return [
    keep([
      name,
      ...(rule ? view(rule, block.examples, retelling ? [] : listed, inScript) : []),
      ...examples(listed, inScript),
      ...bullets(rule?.lines ?? [], inScript),
    ]),
    // «Почему?» is opened.
    ...(block.rules.length > 0
      ? [keep([label("Почему?"), ...block.rules.map((text) => paragraph(inScript(text)))])]
      : []),
  ];
}

const entry = ({ word: target, translation, note }: DigestWord, inScript: Show): Block =>
  line(word(inScript(target)), " – ", grey(translation), ...(note ? [grey(` – ${note}`)] : []));

/** The words of the lesson, in the groups of the page. A heading stays with its first word. */
function words(list: Digest["words"], inScript: Show): Block[] {
  const groups = wordGroups(list);
  return (groups.length > 0 ? groups : [{ title: "Слова", words: list }]).flatMap((group) => {
    const [first, ...rest] = group.words.map((w) => entry(w, inScript));
    return first ? [keep([{ text: group.title, style: "rule" }, first]), ...rest] : [];
  });
}

/** An open lesson of «Конспекты»: its name, its rules and its words. */
export function lessonPart(
  { heading, topic: title, digest }: { heading: string; topic?: string; digest: Digest },
  language: LanguageCode,
  cyrillic: boolean,
): Block[] {
  const inScript = show(language, cyrillic);
  const views = digest.blocks.some((b) => b.view);
  const retelling = digest.blocks.some((b) => b.view?.kind === "lines");
  return [
    { text: heading, style: "part" },
    ...(title ? [paragraph(title)] : []),
    ...(!views && digest.about ? [paragraph(digest.about)] : []),
    ...digest.blocks.flatMap((block) => topic(block, views, retelling, inScript)),
    ...words(digest.words, inScript),
  ];
}
