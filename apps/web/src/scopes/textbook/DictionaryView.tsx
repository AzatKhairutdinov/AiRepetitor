import { useEffect, useMemo, useState } from "react";
import { Combobox } from "@/components/kit/combobox.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { ScriptToggle, useSerbianScript } from "@/shared/serbian/script.tsx";
import { latinToCyrillic } from "@/shared/serbian/transliterate.ts";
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

/**
 * «Словарь»: the words in one alphabetical list with letter headings, the Topics to filter by and
 * the search, which marks the word the Learner chooses.
 */
export function DictionaryView({
  dictionary,
  language,
}: {
  dictionary: Dictionary;
  language: LanguageCode;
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
  // A Topic that left the Dictionary filters nothing.
  const topic = dictionary.topics.find((t) => t.id === topicId);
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
  const tags = [
    { id: undefined, title: "Все темы", count: words.length },
    ...dictionary.topics.map((t) => ({ id: t.id, title: t.title, count: t.words.length })),
  ];

  return (
    <main aria-label="Словарь" className="flex w-full min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Text as="h1" variant="title">
          Словарь
        </Text>
        {first && (
          <Combobox
            className="w-full md:w-105"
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
          <div role="group" aria-label="Темы" className="flex flex-wrap gap-2">
            {tags.map((tag) => {
              const on = tag.id === topic?.id;
              return (
                <Button
                  key={tag.id ?? "all"}
                  type="button"
                  size="tag"
                  variant={on ? "default" : "glass"}
                  aria-pressed={on}
                  onClick={() => setTopicId(tag.id)}
                >
                  {tag.title} · {tag.count}
                </Button>
              );
            })}
          </div>
          <div className="box-border columns-1 gap-14 rounded-panel border border-ivory-line bg-ivory px-4 py-5 shadow-glass md:columns-2 md:px-12 md:py-8">
            {groups.map((group) => (
              <section key={group.letter}>
                <Text
                  as="h2"
                  variant="heading"
                  className="mt-4 mb-2 break-after-avoid text-sheet-heading"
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
