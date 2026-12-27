import { Fragment, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { Combobox } from "@/components/kit/combobox.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Toast } from "@/components/kit/toast.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { ScriptToggle, useSerbianScript } from "@/shared/serbian/script.tsx";
import { latinToCyrillic } from "@airepetitor/formats/serbian";
import type {
  Dictionary,
  LanguageCode,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { ConjugationDialog } from "./ConjugationDialog.tsx";
import { type Entry, IN_LANGUAGE, alphabetical, headword, searchWords } from "./dictionary.ts";
import { TopicDialog } from "./TopicDialog.tsx";
import { useKnownMark } from "./useKnownMark.ts";
import { useWideScreen } from "./useWideScreen.ts";
import { type Move, useWordMoves } from "./useWordMoves.ts";

const rowId = (id: string) => `word-${id}`;

/** The «я» pronoun at the start of a verb form, as each language writes it. */
const PRONOUN = /^(?:(?:yo|je|eu|io|ich|ja) |j['’])/;

/** The order of the names of the Topics on the screen. */
const byTitle = new Intl.Collator("ru");

/** The one ivory sheet of the page. */
const sheetClass =
  "box-border rounded-panel border border-ivory-line bg-ivory px-4 py-5 shadow-glass md:px-12 md:py-9";

/**
 * A column beside the words: it stays below the top menu and scrolls in itself. Below `md` the menu
 * has two rows, so the column stops lower.
 */
const sideColumnClass =
  "box-border sm:sticky sm:top-32 sm:max-h-below-menu sm:shrink-0 sm:overflow-y-auto md:top-24";

/**
 * «Словарь» on one sheet: the search, the Topics at the side, the words in one column in alphabetical
 * order and the details of one word. From `lg` the details stand in a card beside the words; below it
 * they open under the row. Below `sm` the Topics are a list beside the search.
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
  const wide = useWideScreen();

  const [query, setQuery] = useState("");
  const [topicId, setTopicId] = useState<string>();
  // The word the Learner chose. The card shows it, or below `lg` it is open under its row.
  const [chosen, setChosen] = useState<string>();
  // The word chosen in the search, which the page scrolls to: nothing else scrolls to a row. An object
  // for each choice, so that the same word chosen again is shown again.
  const [found, setFound] = useState<{ id: string }>();
  // The word whose window of Topics is open, with the button that opened it.
  const [picking, setPicking] = useState<{ id: string; opener: HTMLElement }>();
  // The same for the window «Спряжение».
  const [conjugating, setConjugating] = useState<{ id: string; opener: HTMLElement }>();
  const { message, move, dismiss: dismissMove } = useWordMoves(profileId);
  const known = useKnownMark(profileId);
  const list = useRef<HTMLUListElement>(null);
  const card = useRef<HTMLElement>(null);
  const topicsId = useId();

  const words = useMemo(
    () => alphabetical(dictionary, language, cyrillic),
    [dictionary, language, cyrillic],
  );
  // A Topic with no words is not listed. A chosen Topic that left the Dictionary or lost its last
  // word filters nothing. «Разобрать» comes first, then the rest by name. The window of Topics keeps
  // the order of the Dictionary.
  const topics = dictionary.topics
    .filter((t) => t.words.length > 0)
    .toSorted(
      (a, b) => Number(!!b.unsorted) - Number(!!a.unsorted) || byTitle.compare(a.title, b.title),
    );
  const topic = topics.find((t) => t.id === topicId);
  const listed = useMemo(
    () => (topic ? words.filter((w) => w.topicId === topic.id) : words),
    [words, topic],
  );
  // The one word with its details. The card always has one, so it starts with the first word of the
  // list; below `lg` only a chosen word is open.
  const current = listed.find((w) => w.id === chosen) ?? (wide ? listed[0] : undefined);
  const suggested = searchWords(words, query, language);
  const unsortedId = topics.find((t) => t.unsorted)?.id;
  const picked = words.find((w) => w.id === picking?.id);
  const conjugated = words.find((w) => w.id === conjugating?.id);

  useEffect(() => {
    if (found) document.getElementById(rowId(found.id))?.scrollIntoView({ block: "center" });
  }, [found]);

  const changeTopic = (id: string | undefined) => {
    if (id === topic?.id) return;
    setTopicId(id);
    setChosen(undefined);
    // A new list starts at its top, also when the Learner is far down the old one.
    if (list.current && list.current.getBoundingClientRect().top < 0) list.current.scrollIntoView();
  };

  /** The chosen word is shown among all words, with its details. */
  const choose = (id: string) => {
    const word = words.find((w) => w.id === id);
    if (!word) return;
    setQuery(show(word.word));
    setTopicId(undefined);
    setChosen(id);
    setFound({ id });
  };

  /** Keeps the screen right when a move takes a word out of the Topic on it. */
  const takeOut = ({ wordId, to }: Move) => {
    if (!topic || topic.title === to.title) return;
    const at = listed.findIndex((w) => w.id === wordId);
    const rest = listed.filter((w) => w.id !== wordId);
    // With no words left the screen shows «Все слова».
    if (rest.length === 0) changeTopic(undefined);
    // The card takes the next word, or the one before after the last. Below `lg` no other word opens.
    else if (wide && wordId === current?.id) setChosen((rest[at] ?? rest[at - 1])?.id);
  };

  /** «Отменить» brings the word of a move back: it is chosen again, if the list on screen gets it. */
  const bringBack = ({ wordId, from }: Move) => {
    if (!topic || topic.id === from.id) setChosen(wordId);
  };

  const details = (word: Entry) => (
    <WordDetails
      word={word}
      unsorted={word.topicId === unsortedId}
      show={show}
      onKnown={(on) => {
        dismissMove();
        known.mark({ id: word.id, name: show(word.word) }, on);
      }}
      onTopic={(opener) => setPicking({ id: word.id, opener })}
      onForms={(opener) => setConjugating({ id: word.id, opener })}
    />
  );

  const [first] = words;
  const tags = [
    { id: undefined, title: "Все слова", count: words.length, unsorted: false },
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
        {first && (
          <div className="w-full sm:hidden">
            <Label htmlFor={topicsId} className="mb-1.5 block">
              Тема
            </Label>
            <Select
              value={topic?.id ?? "all"}
              onValueChange={(id) => changeTopic(id === "all" ? undefined : id)}
            >
              {/* A long name of a Topic wraps. */}
              <SelectTrigger
                id={topicsId}
                className="h-auto min-h-10 text-left whitespace-normal wrap-break-word"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {tags.map((tag) => (
                  <SelectItem key={tag.id ?? "all"} value={tag.id ?? "all"}>
                    {tag.title} · {tag.count}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      {serbian && <ScriptToggle script={script} onChange={setScript} />}
      {!first ? (
        <EmptyState title="Здесь появятся слова после первого материала." />
      ) : (
        <div className="flex items-start gap-4 lg:gap-6">
          <div
            role="group"
            aria-label="Темы"
            className={cn(sideColumnClass, "p-1 max-sm:hidden sm:w-48 lg:w-52")}
          >
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {tags.map((tag) => {
                const on = tag.id === topic?.id;
                return (
                  <li key={tag.id ?? "all"}>
                    <Button
                      type="button"
                      size="option"
                      variant={on ? "default" : tag.unsorted ? "dashed" : "ghost"}
                      className="w-full"
                      aria-pressed={on}
                      onClick={() => changeTopic(tag.id)}
                    >
                      <span className="min-w-0 flex-1">{tag.title}</span>
                      <span className={cn("tabular-nums", !on && "text-muted-foreground")}>
                        {tag.count}
                      </span>
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
          <ul ref={list} aria-label="Слова" className="m-0 min-w-0 flex-1 list-none p-0">
            {listed.map((w) => {
              const open = w.id === current?.id;
              return (
                <Row
                  key={w.id}
                  word={w}
                  wide={wide}
                  open={open}
                  show={show}
                  // Below `lg` a tap on the open word closes it.
                  onTap={() => setChosen(!wide && open ? undefined : w.id)}
                  onEnter={() => {
                    setChosen(w.id);
                    card.current?.focus({ preventScroll: true });
                  }}
                >
                  {!wide && open && details(w)}
                </Row>
              );
            })}
          </ul>
          {/* One card for every word, so that the focus stays on its button when the word changes. */}
          {wide && current && (
            <section
              ref={card}
              tabIndex={-1}
              aria-label="Карточка слова"
              className={cn(
                sideColumnClass,
                "w-75 rounded-panel border border-ivory-line bg-card p-5 wrap-break-word focus-visible:outline-2 focus-visible:outline-ring",
              )}
              onKeyDown={(event) => {
                if (event.key === "Escape")
                  document.getElementById(rowId(current.id))?.querySelector("button")?.focus();
              }}
            >
              {details(current)}
            </section>
          )}
        </div>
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
            const next: Move = {
              wordId: picked.id,
              word: show(picked.word),
              from: {
                id: picked.topicId,
                title: picked.topic,
                ...(picked.topicId === unsortedId ? { unsorted: true } : {}),
              },
              to: { title: choice.title },
              request: { topic: choice.key },
            };
            known.dismiss();
            takeOut(next);
            move(next);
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
            onAction: () => {
              // «Повторить» moves the word once more.
              if (message.failed) takeOut(message.move);
              else bringBack(message.move);
              message.onAction();
            },
          }))}
      />
    </main>
  );
}

/**
 * One word of the list: with its article and preposition, the translation and the mark «Знаю». The
 * whole row is a button that chooses the word.
 */
function Row({
  word,
  wide,
  open,
  show,
  onTap,
  onEnter,
  children,
}: {
  word: Entry;
  /** The card beside the list shows the chosen word; otherwise it opens under the row. */
  wide: boolean;
  /** The word the card shows, or the one open under its row. */
  open: boolean;
  /** Puts a target-language text into the script on the screen. */
  show: (text: string) => string;
  onTap: () => void;
  /** Enter on a row of a wide screen: the focus goes to the card. */
  onEnter: () => void;
  /** The details under an open row. */
  children: ReactNode;
}) {
  return (
    <li id={rowId(word.id)} className="border-t border-ivory-line py-0.5 first:border-t-0">
      <Button
        type="button"
        size="option"
        variant={open ? "marker" : "ghost"}
        className="w-full"
        aria-current={(wide && open) || undefined}
        aria-expanded={wide ? undefined : open}
        onClick={onTap}
        onKeyDown={(event) => {
          if (!wide || event.key !== "Enter") return;
          // Not a click too.
          event.preventDefault();
          onEnter();
        }}
      >
        <span className="grid min-w-0 flex-1 grid-cols-2 items-baseline gap-x-4">
          <span className="min-w-0">
            <span className="font-semibold">{show(headword(word))}</span>
            {word.preposition && ` ${show(word.preposition)}`}
          </span>
          <span className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2">
            <span className="min-w-0">{word.translation}</span>
            {word.known && <Badge variant="secondary">Знаю</Badge>}
          </span>
        </span>
      </Button>
      {children && <div className="px-3.5 pt-3 pb-4 wrap-break-word">{children}</div>}
    </li>
  );
}

/**
 * The details of one word: the word in large text, its translation, the form of a verb, the example,
 * the button «Спряжение» of a verb with a ready table, the button of the mark «Знаю» and the button of
 * its Topic. The buttons are named with the word for a screen reader.
 */
function WordDetails({
  word,
  unsorted,
  show,
  onKnown,
  onTopic,
  onForms,
}: {
  word: Entry;
  /** The word waits in «Разобрать»: it has no Topic yet. */
  unsorted: boolean;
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
  const irregularClass = "font-bold text-changed";
  const name = show(headword(word));
  return (
    <>
      <Text as="h2" variant="title">
        {name}
        {word.preposition && ` ${show(word.preposition)}`}
      </Text>
      <Text className="mt-1 mb-3">{word.translation}</Text>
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
      {word.example && (
        <Text variant="muted" className="mt-2">
          {show(word.example)}
        </Text>
      )}
      <div className="mt-4 flex flex-col gap-2">
        {word.hasForms && (
          <Button
            type="button"
            size="choice"
            variant="line"
            aria-label={`Спряжение: ${name}`}
            onClick={(event) => onForms(event.currentTarget)}
          >
            Спряжение
          </Button>
        )}
        <Button
          type="button"
          size="choice"
          variant="line"
          aria-label={`${word.known ? "Вернуть в тренировки" : "Уже знаю"}: ${name}`}
          onClick={() => onKnown(!word.known)}
        >
          {word.known ? "Вернуть в тренировки" : "Уже знаю"}
        </Button>
        <Button
          type="button"
          size="choice"
          variant="line"
          aria-label={`Тема слова ${name}: ${unsorted ? "не выбрана" : word.topic}. Изменить`}
          onClick={(event) => onTopic(event.currentTarget)}
        >
          {unsorted ? "Выбрать тему" : `Тема: ${word.topic}`}
        </Button>
      </div>
    </>
  );
}
