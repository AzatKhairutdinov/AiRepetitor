import { listedExamples } from "@/shared/study/listed.ts";
import type {
  LanguageCode,
  Textbook,
  TextbookEntry,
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
  view as viewBlocks,
} from "./sheet.ts";

/**
 * One Entry with the same texts as the page shows: `rule` is what stays on one page, its title,
 * explanation and examples; `rest` follows it.
 */
function entry(item: TextbookEntry, inScript: Show): { rule: Block[]; rest: Block[] } {
  const { rule, view, angles, seeAlso } = item;
  const listed = listedExamples(item);
  const compared = view?.fork?.branches.length === 2 ? view.fork : undefined;
  const explanation: Block[] = view
    ? [
        // A fork of two forms stands over the rest of the view.
        ...(compared
          ? viewBlocks({ kind: view.kind, fork: compared }, item.examples, [], inScript)
          : []),
        ...viewBlocks(
          compared ? { ...view, fork: undefined } : view,
          item.examples,
          listed,
          inScript,
        ),
        ...(item.table ? [table(item.table, inScript, inScript)] : []),
      ]
    : [
        ...rule.map((text) => paragraph(text)),
        ...(item.table ? [table(item.table, inScript, asWritten)] : []),
        ...angles.flatMap((a) => [label(a.heading), paragraph(a.text)]),
      ];
  const exceptions = view ? (item.exceptions ?? []) : [];
  const why = view
    ? [
        ...rule.map((text) => paragraph(inScript(text))),
        ...angles.flatMap((a) => [label(a.heading), paragraph(inScript(a.text))]),
      ]
    : [];
  return {
    rule: [{ text: item.title, style: "rule" }, ...explanation, ...examples(listed, inScript)],
    rest: [
      ...(exceptions.length > 0
        ? [keep([label("Исключения"), ...bullets(exceptions, inScript)])]
        : []),
      ...(why.length > 0 ? [keep([label("Почему?"), ...why])] : []),
      ...(seeAlso.length > 0
        ? [line(grey(`См. также: ${seeAlso.map((s) => s.title).join(", ")}`))]
        : []),
    ],
  };
}

/** «Учебник»: the whole textbook of the language, under a list of contents with page numbers. */
export function textbookPart(
  textbook: Textbook,
  language: LanguageCode,
  cyrillic: boolean,
): Block[] {
  const inScript = show(language, cyrillic);
  return [
    { text: "Учебник", style: "part" },
    { toc: { title: label("Содержание") } },
    ...textbook.sections.flatMap((section) =>
      section.topics.flatMap((topic, t) => {
        // The names of the Section and of the Topic stay with the first rule under them.
        const headings: Block[] = [
          ...(t === 0 ? [{ text: section.title, style: "section" as const, tocItem: true }] : []),
          { text: topic.title, style: "topic", tocItem: true, tocMargin: [12, 0, 0, 0] },
        ];
        const entries = topic.entries.map((item) => entry(item, inScript));
        if (entries.length === 0) return headings;
        return entries.flatMap(({ rule, rest }, i) => [
          keep(i === 0 ? [...headings, ...rule] : rule),
          ...rest,
        ]);
      }),
    ),
  ];
}
