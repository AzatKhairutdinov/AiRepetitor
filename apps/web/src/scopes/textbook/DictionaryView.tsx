import { Fragment, useEffect, useMemo, useState } from "react";
import { Combobox } from "@/components/kit/combobox.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Toast } from "@/components/kit/toast.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { ScriptToggle, useSerbianScript } from "@/shared/serbian/script.tsx";
import { latinToCyrillic } from "@airepetitor/formats/serbian";
import type {
  Dictionary,
  LanguageCode,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { ConjugationDialog } from "./ConjugationDialog.tsx";
import {
  type Entry,
  IN_LANGUAGE,
  alphabetical,
  byLetter,
  headword,
  searchWords,
} from "./dictionary.ts";
import { TopicDialog } from "./TopicDialog.tsx";
import { useKnownMark } from "./useKnownMark.ts";
import { useWordMoves } from "./useWordMoves.ts";

const rowId = (id: string) => `word-${id}`;

/** The «я» pronoun at the start of a verb form, as each language writes it. */
const PRONOUN = /^(?:(?:yo|je|eu|io|ich|ja) |j['’])/;

/** The one ivory sheet of the page. */
const sheetClass =
  "box-border rounded-panel border border-ivory-line bg-ivory px-4 py-5 shadow-glass md:px-12 md:py-9";

/** The buttons of the Topics. On a phone they are one row that scrolls to the edges of the sheet. */
const topicsClass =
  "mb-5 flex flex-wrap gap-2 max-sm:-mx-4 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:px-4 max-sm:py-1";

/**
 * «Словарь» on one sheet: the search, which marks the word the Learner chooses, the Topics to filter
 * by and the words in one alphabetical list with letter headings. The buttons under a word show the
 * forms of a verb, mark it as known and move it to another Topic.
 */
export function DictionaryView({
  profileId,
  dictionary,
  language,
  languageName,
}: {
  profileId: string;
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
  // The word whose window of Topics is open, with the button that opened it.
  const [picking, setPicking] = useState<{ id: string; opener: HTMLElement }>();
  // The same for the window «Спряжение».
  const [conjugating, setConjugating] = useState<{ id: string; opener: HTMLElement }>();
  const { message, move, dismiss: dismissMove } = useWordMoves(profileId);
  const known = useKnownMark(profileId);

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
  const unsortedId = topics.find((t) => t.unsorted)?.id;
  const picked = words.find((w) => w.id === picking?.id);
  const conjugated = words.find((w) => w.id === conjugating?.id);
  const moved = message && !message.failed ? message.move.wordId : undefined;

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
                    <Row
                      key={w.id}
                      word={w}
                      unsorted={w.topicId === unsortedId}
                      marked={w.id === chosen?.id || w.id === moved}
                      show={show}
                      onKnown={(on) => {
                        dismissMove();
                        known.mark({ id: w.id, name: show(w.word) }, on);
                      }}
                      onTopic={(opener) => setPicking({ id: w.id, opener })}
                      onForms={(opener) => setConjugating({ id: w.id, opener })}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
      {picking && picked && (
        <TopicDialog
          word={picked}
          title={`${show(headword(picked))} – ${picked.translation}`}
          unsorted={picked.topicId === unsortedId}
          groups={dictionary.choices}
          opener={picking.opener}
          onClose={() => setPicking(undefined)}
          onChoose={(choice) => {
            known.dismiss();
            move({
              wordId: picked.id,
              word: show(picked.word),
              from: {
                id: picked.topicId,
                title: picked.topic,
                ...(picked.topicId === unsortedId ? { unsorted: true } : {}),
              },
              to: { title: choice.title },
              request: { topic: choice.key },
            });
          }}
        />
      )}
      {conjugating && conjugated && (
        <ConjugationDialog
          profileId={profileId}
          word={conjugated}
          show={show}
          opener={conjugating.opener}
          onClose={() => setConjugating(undefined)}
        />
      )}
      {/* One bar for both changes: the later one takes it. */}
      <Toast
        {...(known.notice ??
          (message && {
            message: message.failed
              ? `Не получилось перенести «${message.move.word}». Слово осталось в теме «${message.move.from.title}».`
              : `«${message.move.word}» теперь в теме «${message.move.to.title}»`,
            action: message.failed ? "Повторить" : "Отменить",
            onAction: message.onAction,
          }))}
      />
    </main>
  );
}

/**
 * One word: with its article and preposition, the translation, the form of a verb, the example,
 * the button «Спряжение» of a verb with a ready table, the mark «Знаю» with its button and the
 * button of its Topic.
 */
function Row({
  word,
  unsorted,
  marked,
  show,
  onKnown,
  onTopic,
  onForms,
}: {
  word: Entry;
  /** The word waits in «Разобрать»: it has no Topic yet. */
  unsorted: boolean;
  /** Chosen in the search, or just moved. */
  marked: boolean;
  /** Puts a target-language text into the script on the screen. */
  show: (text: string) => string;
  /** Puts the mark «Знаю» on the word or removes it. */
  onKnown: (known: boolean) => void;
  /** Opens the window of Topics; gets the button. */
  onTopic: (opener: HTMLElement) => void;
  /** Opens the window «Спряжение»; gets the button. */
  onForms: (opener: HTMLElement) => void;
}) {
  // The form is red, its pronoun is not: the pronoun is the same for every verb. A form that follows
  // the rule is not red at all, as in the window «Спряжение».
  const pronoun = word.form?.match(PRONOUN)?.[0] ?? "";
  // Grey and blue text are not for the marker: a marked row takes the main colour. So does the red
  // form in the dark scheme, where red on the marker is hard to read.
  const irregularClass = cn("font-bold text-changed", marked && "dark:text-foreground");
  return (
    <li
      id={rowId(word.id)}
      aria-current={marked || undefined}
      className={cn(
        "break-inside-avoid border-t border-ivory-line px-2 py-2 wrap-break-word",
        marked && "rounded-lg bg-marker",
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
      {word.form && (
        <Text>
          {word.regularForm ? (
            show(word.form)
          ) : (
            <>
              {show(pronoun)}
              <span className={irregularClass}>{show(word.form.slice(pronoun.length))}</span>
            </>
          )}
        </Text>
      )}
      {word.principalParts && (
        <Text>
          {word.principalParts.map((part, i) => (
            <Fragment key={i === 0 ? "past" : "participle"}>
              {i > 0 && ", "}
              <span className={cn(part.irregular && irregularClass)}>{part.form}</span>
            </Fragment>
          ))}
        </Text>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        {word.example && (
          <Text as="span" variant={marked ? "small" : "muted"} className="min-w-0">
            {show(word.example)}
          </Text>
        )}
        <div className="-mr-2.5 ml-auto flex flex-wrap items-baseline justify-end gap-x-1">
          {word.known && <Badge variant="secondary">Знаю</Badge>}
          {word.hasForms && (
            <Button
              type="button"
              size="inline"
              variant={marked ? "ghost" : "plain"}
              aria-label={`Спряжение: ${show(headword(word))}`}
              onClick={(event) => onForms(event.currentTarget)}
            >
              Спряжение
            </Button>
          )}
          <Button
            type="button"
            size="inline"
            variant={marked ? "ghost" : "plain"}
            aria-label={`${word.known ? "Вернуть в тренировки" : "Уже знаю"}: ${show(headword(word))}`}
            onClick={() => onKnown(!word.known)}
          >
            {word.known ? "Вернуть в тренировки" : "Уже знаю"}
          </Button>
          <Button
            type="button"
            size="inline"
            variant={marked ? "ghost" : "plain"}
            aria-label={`Тема слова ${show(headword(word))}: ${unsorted ? "не выбрана" : word.topic}. Изменить`}
            onClick={(event) => onTopic(event.currentTarget)}
          >
            {unsorted ? "Выбрать тему" : word.topic} ▾
          </Button>
        </div>
      </div>
    </li>
  );
}
