import { Fragment, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router";
import { Doodles } from "@/components/kit/doodles.tsx";
import { Tick } from "@/components/kit/drawn.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Picker } from "@/components/kit/picker.tsx";
import { Spread } from "@/components/kit/spread.tsx";
import { Toast } from "@/components/kit/toast.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { ScriptToggle, useSerbianScript } from "@/shared/serbian/script.tsx";
import { latinToCyrillic } from "@airepetitor/formats/serbian";
import type {
  Dictionary,
  LanguageCode,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { ConjugationView } from "./ConjugationView.tsx";
import { type Entry, alphabetical, headword, searchWords } from "./dictionary.ts";
import { TopicDialog } from "./TopicDialog.tsx";
import { useKnownMark } from "./useKnownMark.ts";
import { useWideScreen } from "./useWideScreen.ts";
import { type Move, useWordMoves } from "./useWordMoves.ts";

const rowId = (id: string) => `word-${id}`;

/** The «я» pronoun at the start of a verb form, as each language writes it. */
const PRONOUN = /^(?:(?:yo|je|eu|io|ich|ja) |j['’])/;

/** The order of the names of the Topics on the screen. */
const byTitle = new Intl.Collator("ru");

/** The id of «Все слова» in the list of Topics. */
const ALL = "all";

// The two sheets of the page. On a computer the notebook is as tall as the window under the menu, and
// each sheet scrolls in itself. `SpreadRow` has no half that scrolls, so the halves are written here.
const bookClass = "flex flex-col spread:h-open-sheet spread:flex-row";
const halfClass = "relative box-border min-w-0 pr-4 pl-10 spread:min-h-0 spread:basis-1/2";
const leftHalfClass = "spread:flex spread:flex-col spread:pr-12 spread:pl-18";
const rightHalfClass = "spread:overflow-y-auto spread:pr-18 spread:pl-12";

/**
 * «Словарь» on two sheets: the search, the Topics and the words in alphabetical order on the left one,
 * one word with its details on the right one. Where the window has one sheet, the details open under
 * the row. «Спряжение» takes the place of the page until the Learner goes back.
 */
export function DictionaryView({
  profileId,
  dictionary,
  language,
  languageName,
  readOnly,
}: {
  profileId: string;
  dictionary: Dictionary;
  language: LanguageCode;
  /** The language in Russian, e.g. «Испанский». */
  languageName: string;
  /** A read-only notebook: its words take no change. */
  readOnly?: boolean;
}) {
  const [script, setScript] = useSerbianScript();
  const serbian = language === "sr";
  const cyrillic = serbian && script === "cyrillic";
  const show = (text: string) => (cyrillic ? latinToCyrillic(text) : text);
  const wide = useWideScreen();

  const [query, setQuery] = useState("");
  const [topicId, setTopicId] = useState<string>();
  // The word the Learner chose. The card shows it, or on one sheet it is open under its row.
  const [chosen, setChosen] = useState<string>();
  // The word whose window of Topics is open, with the button that opened it.
  const [picking, setPicking] = useState<{ id: string; opener: HTMLElement }>();
  // The word whose «Спряжение» is open, and the address it was opened at: a tap on «Словарь» in the
  // top menu is a new one, so it closes the page too.
  const { key: address } = useLocation();
  const [conjugating, setConjugating] = useState<{ id: string; address: string }>();
  // Where the Learner was when «Спряжение» opened.
  const place = useRef<{ opener: HTMLElement; page: number; list: number }>(undefined);
  const { message, move, dismiss: dismissMove } = useWordMoves(profileId);
  const known = useKnownMark(profileId);
  const list = useRef<HTMLUListElement>(null);
  const card = useRef<HTMLElement>(null);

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
  const listed = useMemo(() => {
    if (query.trim()) return searchWords(words, query, language);
    return topic ? words.filter((w) => w.topicId === topic.id) : words;
  }, [words, topic, query, language]);
  // The one word with its details. The card always has one, so it starts with the first word of the
  // list; on one sheet only a chosen word is open.
  const current = listed.find((w) => w.id === chosen) ?? (wide ? listed[0] : undefined);
  const unsortedId = topics.find((t) => t.unsorted)?.id;
  const picked = words.find((w) => w.id === picking?.id);
  const conjugated =
    conjugating?.address === address ? words.find((w) => w.id === conjugating.id) : undefined;
  const conjugatedId = conjugated?.id;

  // «Спряжение» starts at its top. The way back leads to the same word, at the same place.
  useLayoutEffect(() => {
    if (conjugatedId) {
      window.scrollTo(0, 0);
      return;
    }
    const back = place.current;
    if (!back) return;
    place.current = undefined;
    if (list.current) list.current.scrollTop = back.list;
    window.scrollTo(0, back.page);
    back.opener.focus({ preventScroll: true });
  }, [conjugatedId]);

  /** A new list starts at its top. */
  const toTop = () => {
    if (list.current) list.current.scrollTop = 0;
  };

  /** The search looks through all words, so it leaves the Topic. */
  const search = (value: string) => {
    setQuery(value);
    setTopicId(undefined);
    toTop();
  };

  const changeTopic = (id: string | undefined) => {
    if (id === topic?.id && !query) return;
    setQuery("");
    setTopicId(id);
    setChosen(undefined);
    toTop();
  };

  /** Keeps the screen right when a move takes a word out of the Topic on it. */
  const takeOut = ({ wordId, to }: Move) => {
    if (!topic || topic.title === to.title) return;
    const at = listed.findIndex((w) => w.id === wordId);
    const rest = listed.filter((w) => w.id !== wordId);
    // With no words left the screen shows «Все слова».
    if (rest.length === 0) changeTopic(undefined);
    // The card takes the next word, or the one before after the last. On one sheet no other word opens.
    else if (wide && wordId === current?.id) setChosen((rest[at] ?? rest[at - 1])?.id);
  };

  /** «Отменить» brings the word of a move back: it is chosen again, if the list on screen gets it. */
  const bringBack = ({ wordId, from }: Move) => {
    if (!topic || topic.id === from.id) setChosen(wordId);
  };

  const details = (word: Entry) => (
    <WordDetails
      word={word}
      underRow={!wide}
      unsorted={word.topicId === unsortedId}
      show={show}
      readOnly={readOnly}
      onKnown={(on) => {
        dismissMove();
        known.mark({ id: word.id, name: show(word.word) }, on);
      }}
      onTopic={(opener) => setPicking({ id: word.id, opener })}
      onForms={(opener) => {
        place.current = { opener, page: window.scrollY, list: list.current?.scrollTop ?? 0 };
        setConjugating({ id: word.id, address });
      }}
    />
  );

  const [first] = words;
  const tags = [
    { id: ALL, label: "Все слова", hint: String(words.length), current: !topic },
    ...topics.map((t) => ({
      id: t.id,
      label: t.title,
      hint: String(t.words.length),
      current: t.id === topic?.id,
    })),
  ];

  return (
    // One box as wide as the page, so the width of the sheets does not follow the words. It holds the
    // `Toast` too: with no message, that must take no row of its own under the sheets.
    <div className="w-full min-w-0">
      {conjugated && (
        <ConjugationView
          profileId={profileId}
          word={conjugated}
          show={show}
          wide={wide}
          onBack={() => setConjugating(undefined)}
        />
      )}
      {/* Kept while «Спряжение» is open, so the search, the Topic and the word stay. */}
      <main aria-label="Словарь" className="min-w-0" hidden={conjugated !== undefined}>
        <Spread className={bookClass}>
          <div className={cn(halfClass, leftHalfClass)}>
            <Text as="h1" variant="sheetTitle">
              Словарь
            </Text>
            <Text variant="muted">{languageName}</Text>
            {serbian && <ScriptToggle script={script} onChange={setScript} />}
            {!first ? (
              <EmptyState className="mt-6" title="Здесь появятся слова после первого материала." />
            ) : (
              <>
                <div className="mt-6 border-b-2 border-foreground">
                  <Input
                    type="search"
                    variant="line"
                    aria-label="Найти слово"
                    placeholder="Найти слово"
                    value={query}
                    onChange={(event) => search(event.target.value)}
                  />
                </div>
                <div className="mt-4">
                  <Picker items={tags} onChoose={(id) => changeTopic(id === ALL ? undefined : id)}>
                    <span className="sr-only">Тема: </span>
                    {topic?.title ?? "Все слова"}
                  </Picker>
                </div>
                {/* The box is wider than the column of words, so it clips no highlight and no focus. */}
                <ul
                  ref={list}
                  aria-label="Слова"
                  className="-mx-4 my-0 mt-2 list-none px-4 py-0 spread:min-h-0 spread:flex-1 spread:overflow-y-auto"
                >
                  {listed.map((w) => {
                    const open = w.id === current?.id;
                    return (
                      <Row
                        key={w.id}
                        word={w}
                        wide={wide}
                        open={open}
                        show={show}
                        // On one sheet a tap on the open word closes it.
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
                {listed.length === 0 && (
                  <Text role="status">Такого слова нет. Проверьте буквы.</Text>
                )}
              </>
            )}
          </div>
          {/* One card for every word, so that the focus stays on its button when the word changes. */}
          {wide && current && (
            <div className={cn(halfClass, rightHalfClass)}>
              <section
                ref={card}
                tabIndex={-1}
                aria-label="Карточка слова"
                className="-mx-2 rounded-panel p-2 wrap-break-word focus-visible:outline-2 focus-visible:outline-ring"
                onKeyDown={(event) => {
                  if (event.key === "Escape")
                    document.getElementById(rowId(current.id))?.querySelector("button")?.focus();
                }}
              >
                {details(current)}
              </section>
            </div>
          )}
          {/* An empty «Словарь» has a free corner too. */}
          <Doodles screen="dictionary" place={first ? "margin" : "both"} />
        </Spread>
      </main>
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
    </div>
  );
}

/**
 * One word of the list: with its article and preposition, the translation and a drawn tick at a known
 * word. The whole row is a button that chooses the word.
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
    // The words and the lines start on the line of the title; only the highlight of a row reaches
    // a little past it.
    <li id={rowId(word.id)} className="flex flex-col border-b border-border py-1">
      <Button
        type="button"
        size="row"
        className="-mx-2.25 w-auto px-2"
        variant={open ? "marker" : "ghost"}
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
          {/* The open row lies under the marker. */}
          <span className={cn("min-w-0", open ? "text-brand-on-marker" : "text-primary")}>
            <span className="font-semibold">{show(headword(word))}</span>
            {word.preposition && ` ${show(word.preposition)}`}
          </span>
          <span className="min-w-0">{word.translation}</span>
        </span>
        <span className="w-5 shrink-0">{word.known && <Tick label="Знаю" />}</span>
      </Button>
      {children && <div className="py-4 wrap-break-word">{children}</div>}
    </li>
  );
}

/**
 * The details of one word: the word in large text, its translation, the form of a verb, «Спряжение» of
 * a verb with a ready table, the example, the button of its Topic and the button of the mark «Знаю».
 * A read-only notebook has neither of the two buttons. Under a row the word and the translation are in the row already. The buttons are named with the word
 * for a screen reader.
 */
function WordDetails({
  word,
  underRow,
  unsorted,
  show,
  readOnly,
  onKnown,
  onTopic,
  onForms,
}: {
  word: Entry;
  /** The details open under the row of the word, not in the card. */
  underRow: boolean;
  /** The word waits in «Разобрать»: it has no Topic yet. */
  unsorted: boolean;
  /** Puts a target-language text into the script on the screen. */
  show: (text: string) => string;
  readOnly?: boolean;
  /** Puts the mark «Знаю» on the word or removes it. */
  onKnown: (known: boolean) => void;
  /** Opens the window of Topics; gets the button. */
  onTopic: (opener: HTMLElement) => void;
  /** Opens «Спряжение»; gets the button. */
  onForms: (opener: HTMLElement) => void;
}) {
  // The form is red, its pronoun is not: the pronoun is the same for every verb. A form that follows
  // the rule is not red at all, as in «Спряжение».
  const pronoun = word.form?.match(PRONOUN)?.[0] ?? "";
  const irregularClass = "font-bold text-changed";
  const name = show(headword(word));
  return (
    <>
      {!underRow && (
        <>
          <Text as="h2" variant="hero" className="text-primary wrap-anywhere">
            {name}
            {word.preposition && ` ${show(word.preposition)}`}
          </Text>
          <Text variant="heading" className="mt-2 mb-4 font-normal">
            {word.translation}
          </Text>
        </>
      )}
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
      {word.hasForms && (
        <Button
          type="button"
          variant="link"
          size="underline"
          aria-label={`Спряжение: ${name}`}
          onClick={(event) => onForms(event.currentTarget)}
        >
          Спряжение
        </Button>
      )}
      {word.example && <Text className="mt-2">{show(word.example)}</Text>}
      {!readOnly && (
        <div className="mt-6 flex flex-col items-start gap-4">
          <Button
            type="button"
            size="choice"
            variant="outline"
            aria-label={`Тема слова ${name}: ${unsorted ? "не выбрана" : word.topic}. Изменить`}
            onClick={(event) => onTopic(event.currentTarget)}
          >
            {unsorted ? "Выбрать тему" : `Тема: ${word.topic}`}
          </Button>
          <Button
            type="button"
            size="choice"
            aria-label={`${word.known ? "Вернуть в тренировки" : "Уже знаю"}: ${name}`}
            onClick={() => onKnown(!word.known)}
          >
            {word.known ? "Вернуть в тренировки" : "Уже знаю"}
          </Button>
        </div>
      )}
    </>
  );
}
