// The text of the studied language on «Конспект» and «Учебник»: its script, and each of its words to
// tap for a translation (wordWindow.tsx). A word is a run of Latin letters in the stored text, so the
// API finds it at the same place.
import { latinToCyrillic } from "@airepetitor/formats/serbian";
import { lineWords, phraseAt } from "@airepetitor/formats/tapped-words";
import { Fragment, createContext, useContext, useMemo, useRef, useState } from "react";
import type * as React from "react";
import { type Tapped, WordWindow } from "./wordWindow.tsx";

/** A part of a text with its own look, e.g. the changing part of a stem. */
export interface Run {
  text: string;
  mark?: (children: React.ReactNode) => React.ReactNode;
}

/** The line a text stands in: the context of its words. A text with none is a line of its own. */
export interface Line {
  /** The whole line, when the text is only a part of it. */
  phrase?: string;
  /** The Russian of the line, when the page shows one. */
  translation?: string;
  /** How many words of the line stand before the text. */
  at?: number;
}

/**
 * Texts that stand apart on the page and are read as one, e.g. the parts of a formula: the line of
 * each. The dash between them has no word, so the words keep their count.
 */
export function oneLine(texts: readonly string[]): Line[] {
  const phrase = texts.join(" — ");
  let at = 0;
  return texts.map((text) => {
    const line = { phrase, at };
    at += lineWords(text).length;
    return line;
  });
}

/** Where the words of a part of a page come from: its lesson, or its rule, and its topic. */
interface Source {
  materialId?: string;
  entryId?: string;
  topic?: string;
}

interface TargetLanguage {
  /** Applied to every target-language string just before it is shown. */
  script: (text: string) => string;
  profileId?: string;
  /** Opens the window of a word, or closes it: with no word, or with the word it already shows. */
  open?: (tapped?: Omit<Tapped, "key">) => void;
}

const same = (text: string) => text;

const TargetContext = createContext<TargetLanguage>({ script: same });
const SourceContext = createContext<Source>({});

/**
 * The script of the target language for everything inside, and the one window of its words.
 * `cyrillic` shows Serbian Latin text in Cyrillic. With `profileId`, a word of a text under a
 * `WordSource` opens the window. With `canAdd={false}` the window has no «В словарь».
 */
export function TargetLanguageProvider({
  cyrillic = false,
  profileId,
  canAdd = true,
  children,
}: {
  cyrillic?: boolean;
  profileId?: string;
  canAdd?: boolean;
  children: React.ReactNode;
}) {
  const script = cyrillic ? latinToCyrillic : same;
  const [tapped, setTapped] = useState<Tapped>();
  const count = useRef(0);
  const value = useMemo(
    () => ({
      script,
      profileId,
      open: (next?: Omit<Tapped, "key">) => {
        const key = ++count.current;
        setTapped((now) => (next && now?.element !== next.element ? { ...next, key } : undefined));
      },
    }),
    [script, profileId],
  );
  return (
    <TargetContext.Provider value={value}>
      {children}
      {tapped && (
        <WordWindow
          key={tapped.key}
          tapped={tapped}
          script={script}
          canAdd={canAdd}
          // A window that closes late must not close the next one.
          onClose={() => setTapped((now) => (now === tapped ? undefined : now))}
        />
      )}
    </TargetContext.Provider>
  );
}

/** Names the lesson or the rule of the texts inside; a part inside may name its own topic. */
export function WordSource({ children, ...source }: Source & { children: React.ReactNode }) {
  const outer = useContext(SourceContext);
  return (
    <SourceContext.Provider value={{ ...outer, ...source }}>{children}</SourceContext.Provider>
  );
}

/** The script of the target language, for a text that a part shows with no words to tap. */
export const useScript = () => useContext(TargetContext).script;

/** A word under the pointer, and the one whose window is open. Paper shows neither. */
const WORD_CLASS =
  "cursor-pointer rounded-sm hover:bg-primary/12 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring data-open:bg-primary/12 print:cursor-auto print:bg-transparent";

function Word({
  onTap,
  children,
}: {
  onTap: (element: HTMLElement) => void;
  children: React.ReactNode;
}) {
  return (
    <span
      data-slot="word"
      role="button"
      tabIndex={0}
      aria-haspopup="dialog"
      className={WORD_CLASS}
      onClick={(event) => {
        // A selection is there to be copied.
        if (window.getSelection()?.isCollapsed !== false) onTap(event.currentTarget);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onTap(event.currentTarget);
      }}
    >
      {children}
    </span>
  );
}

/**
 * The runs of a text with each of its words as one node, also a word that crosses runs, e.g. a stem
 * and its ending.
 */
function withWords(
  runs: readonly Run[],
  words: ReturnType<typeof lineWords>,
  script: (text: string) => string,
  word: (children: React.ReactNode, index: number) => React.ReactNode,
) {
  const text = runs.map((r) => r.text).join("");
  const starts = runs.map((_, i) => runs.slice(0, i).reduce((sum, r) => sum + r.text.length, 0));
  const wrap = (run: Run, key: React.Key, children: React.ReactNode) => (
    <Fragment key={key}>{run.mark ? run.mark(children) : children}</Fragment>
  );
  /** The text from one place to another, each piece in the look of its run. */
  const slices = (from: number, to: number) =>
    runs.flatMap((run, i) => {
      const part = run.text.slice(Math.max(from - starts[i]!, 0), Math.max(to - starts[i]!, 0));
      return part ? [wrap(run, i, script(part))] : [];
    });

  const out: React.ReactNode[] = [];
  let written = 0;
  let next = 0;
  runs.forEach((run, i) => {
    const end = starts[i]! + run.text.length;
    const inside: React.ReactNode[] = [];
    let found = words[next];
    while (found && found.start + found.word.length <= end) {
      if (written < found.start) inside.push(script(text.slice(written, found.start)));
      inside.push(<Fragment key={found.start}>{word(script(found.word), next)}</Fragment>);
      written = found.start + found.word.length;
      found = words[++next];
    }
    const crossing = found && found.start < end ? found : undefined;
    const to = crossing ? crossing.start : end;
    if (written < to) {
      inside.push(script(text.slice(written, to)));
      written = to;
    }
    if (inside.length > 0) out.push(wrap(run, `run-${i}`, inside));
    if (!crossing) return;
    written = crossing.start + crossing.word.length;
    out.push(
      <Fragment key={crossing.start}>{word(slices(crossing.start, written), next++)}</Fragment>,
    );
  });
  return out;
}

/**
 * A TargetText field, or a Russian text with words of the studied language. Under a `WordSource`
 * each word opens a window with its translation. `asWritten` keeps the stored letters, also when the
 * page shows Cyrillic.
 */
export function Target({
  text,
  line,
  asWritten = false,
}: {
  text: string | readonly Run[];
  line?: Line;
  asWritten?: boolean;
}) {
  const { script, profileId, open } = useContext(TargetContext);
  const source = useContext(SourceContext);
  const runs = typeof text === "string" ? [{ text }] : text;
  const joined = runs.map((r) => r.text).join("");
  const tappable = profileId !== undefined && (source.materialId ?? source.entryId) !== undefined;

  const tap = (element: HTMLElement, index: number) => {
    // A word inside a link or a button does only what that does.
    if (element.parentElement?.closest("a, button, summary, label, [role=button]")) return;
    const { phrase, position } = phraseAt(line?.phrase ?? joined, (line?.at ?? 0) + index);
    open?.({
      element,
      profileId: profileId!,
      request: {
        materialId: source.materialId,
        entryId: source.entryId,
        topic: source.topic?.slice(0, 200),
        translation: line?.translation?.slice(0, 500),
        phrase,
        position,
      },
      word: element.textContent,
    });
  };

  return withWords(
    runs,
    tappable ? lineWords(joined) : [],
    asWritten ? same : script,
    (children, index) => <Word onTap={(element) => tap(element, index)}>{children}</Word>,
  );
}
