import { useEffect, useMemo, useState } from "react";
import { Combobox } from "@/components/kit/combobox.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { ScriptToggle, useSerbianScript } from "@/shared/serbian/script.tsx";
import { latinToCyrillic } from "@airepetitor/formats/serbian";
import type {
  Dictionary,
  LanguageCode,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import {
  type Entry,
  IN_LANGUAGE,
  alphabetical,
  byLetter,
  headword,
  searchWords,
} from "./dictionary.ts";

const rowId = (id: string) => `word-${id}`;

/** The one ivory sheet of the page. */
const sheetClass =
  "box-border rounded-panel border border-ivory-line bg-ivory px-4 py-5 shadow-glass md:px-12 md:py-9";

/** The buttons of the Topics. On a phone they are one row that scrolls to the edges of the sheet. */
const topicsClass =
  "mb-5 flex flex-wrap gap-2 max-sm:-mx-4 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:px-4 max-sm:py-1";

/**
 * «Словарь» on one sheet: the search, which marks the word the Learner chooses, the Topics to filter
 * by and the words in one alphabetical list with letter headings.
 */
export function DictionaryView({
  dictionary,
  language,
  languageName,
}: {
  dictionary: Dictionary;
  language: LanguageCode;
  /** The language in Russian, e.g. «Испанский». */
  languageName: string;
}) {
  const [script, setScript] = useSerbianScript();
  const serbian = language === "sr";
  const cyrillic = serbian && script === "cyrillic";
  const show = (text: string) => (cyrillic ? latinToCyrillic(text) : text);

  const [query, setQuery] = useState("");
  const [topicId, setTopicId] = useState<string>();
  // An object for each choice, so that the same word chosen again is shown again.
  const [chosen, setChosen] = useState<{ id: string }>();

  const words = useMemo(
    () => alphabetical(dictionary, language, cyrillic),
    [dictionary, language, cyrillic],
  );
  // A Topic with no words has no button. A chosen Topic that left the Dictionary or lost its last
  // word filters nothing.
  const topics = dictionary.topics.filter((t) => t.words.length > 0);
  const topic = topics.find((t) => t.id === topicId);
  const groups = useMemo(
    () => byLetter(topic ? words.filter((w) => w.topicId === topic.id) : words, language, cyrillic),
    [words, topic, language, cyrillic],
  );
  const suggested = searchWords(words, query, language);

  useEffect(() => {
    if (chosen) document.getElementById(rowId(chosen.id))?.scrollIntoView({ block: "center" });
  }, [chosen]);

  /** The chosen word is shown among all words, marked. */
  const choose = (id: string) => {
    const word = words.find((w) => w.id === id);
    if (!word) return;
    setQuery(show(word.word));
    setTopicId(undefined);
    setChosen({ id });
  };

  const [first] = words;
  // «Разобрать» comes first among the Topics of the answer, so it stands right after «Все».
  const tags = [
    { id: undefined, title: "Все", count: words.length, unsorted: false },
    ...topics.map((t) => ({
      id: t.id,
      title: t.title,
      count: t.words.length,
      unsorted: t.unsorted,
    })),
  ];

  return (
    // On a phone the sheet is as wide as the top menu.
    <main aria-label="Словарь" className={cn(sheetClass, "min-w-0 max-md:-mx-3")}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <Text variant="muted">Словарь · {languageName}</Text>
          <Text as="h1" variant="sheetTitle" className="wrap-break-word">
            {topic?.title ?? "Все слова"}
          </Text>
        </div>
        {first && (
          <Combobox
            className="w-full md:w-95"
            label={`Поиск ${IN_LANGUAGE[language]} или по-русски`}
            placeholder={`Например, ${show(first.word)} или ${first.translation}`}
            value={query}
            onValueChange={setQuery}
            options={suggested.map((w) => ({
              id: w.id,
              label: show(headword(w)),
              hint: w.translation,
            }))}
            onChoose={choose}
            empty="Такого слова пока нет в словаре"
          />
        )}
      </div>
      {serbian && <ScriptToggle script={script} onChange={setScript} />}
      {!first ? (
        <EmptyState title="Здесь появятся слова после первого материала." />
      ) : (
        <>
          <div role="group" aria-label="Темы" className={topicsClass}>
            {tags.map((tag) => {
              const on = tag.id === topic?.id;
              return (
                <Button
                  key={tag.id ?? "all"}
                  type="button"
                  size="tag"
                  variant={on ? "default" : tag.unsorted ? "dashed" : "line"}
                  aria-pressed={on}
                  onClick={() => setTopicId(tag.id)}
                >
                  {tag.title} · {tag.count}
                </Button>
              );
            })}
          </div>
          <div className="columns-1 gap-14 md:columns-2">
            {groups.map((group) => (
              <section key={group.letter}>
                {/* The space above is padding: the browser drops a top margin at a column break. */}
                <Text
                  as="h2"
                  variant="heading"
                  className="mb-2 break-after-avoid pt-4 text-sheet-heading"
                >
                  {group.letter}
                </Text>
                <ul className="m-0 list-none p-0">
                  {group.entries.map((w) => (
                    <Row key={w.id} word={w} chosen={w.id === chosen?.id} show={show} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </main>
  );
}

/** One word: with its article and preposition, the translation, the example and the Topic. */
function Row({
  word,
  chosen,
  show,
}: {
  word: Entry;
  chosen: boolean;
  /** Puts a target-language text into the script on the screen. */
  show: (text: string) => string;
}) {
  // Grey text is not for the marker: the chosen row takes the main colour.
  const quiet = chosen ? "small" : "muted";
  return (
    <li
      id={rowId(word.id)}
      aria-current={chosen || undefined}
      className={cn(
        "break-inside-avoid border-t border-ivory-line px-2 py-2 wrap-break-word",
        chosen && "rounded-lg bg-marker",
      )}
    >
      <div className="flex items-baseline justify-between gap-4">
        <Text as="span" className="min-w-0">
          <span className="font-semibold">{show(headword(word))}</span>
          {word.preposition && ` ${show(word.preposition)}`}
        </Text>
        <Text as="span" className="min-w-0 text-right">
          {word.translation}
        </Text>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        {word.example && (
          <Text as="span" variant={quiet} className="min-w-0">
            {show(word.example)}
          </Text>
        )}
        <Text as="span" variant={quiet} className="ml-auto min-w-0 text-right">
          {word.topic}
        </Text>
      </div>
    </li>
  );
}
