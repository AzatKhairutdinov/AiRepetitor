import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { DigestWord } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { latinToCyrillic } from "@airepetitor/formats/serbian";
import { type WordIndex, indexWords, splitByEntries } from "./match.ts";

interface TargetLanguage {
  index: WordIndex<DigestWord>;
  /** Applied to every target-language string just before it is shown. */
  script: (text: string) => string;
}

const same = (text: string) => text;

const TargetContext = createContext<TargetLanguage>({
  index: { entries: new Map(), longest: 0 },
  script: same,
});

/**
 * Words with hints and the script of the target language for everything inside.
 * `cyrillic` shows Serbian Latin text in Cyrillic.
 */
export function TargetLanguageProvider({
  words,
  cyrillic = false,
  children,
}: {
  words: readonly DigestWord[];
  cyrillic?: boolean;
  children: React.ReactNode;
}) {
  const value = useMemo(
    () => ({
      index: indexWords(words, (w) => w.word),
      script: cyrillic ? latinToCyrillic : same,
    }),
    [words, cyrillic],
  );
  return <TargetContext.Provider value={value}>{children}</TargetContext.Provider>;
}

/** The script of the target language, for a text that a part shows with no hints. */
export const useScript = () => useContext(TargetContext).script;

/**
 * A TargetText field. Words found in «Слова» get a hint; `hints={false}` shows the text only,
 * e.g. in the list of words itself.
 */
export function Target({ text, hints = true }: { text: string; hints?: boolean }) {
  const { index, script } = useContext(TargetContext);
  if (!hints || index.entries.size === 0) return <>{script(text)}</>;
  return (
    <>
      {splitByEntries(text, index).map((piece, i) =>
        piece.entry ? (
          <WordHint key={i} word={piece.entry}>
            {script(piece.text)}
          </WordHint>
        ) : (
          script(piece.text)
        ),
      )}
    </>
  );
}

/**
 * A word with its translation: on hover on a desktop, on tap on a phone, Enter or Space from the
 * keyboard. Escape or a tap elsewhere closes it.
 */
function WordHint({ word, children }: { word: DigestWord; children: React.ReactNode }) {
  const { script } = useContext(TargetContext);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const hintRef = useRef<HTMLSpanElement>(null);
  const hintId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  // Keeps the hint on screen: a word near the right edge shifts its hint left.
  const place = () =>
    requestAnimationFrame(() => {
      const hint = hintRef.current;
      if (!hint) return;
      hint.style.left = "";
      const rect = hint.getBoundingClientRect();
      const over = rect.right - (document.documentElement.clientWidth - 8);
      if (over > 0) hint.style.left = `${-Math.min(over, rect.left - 8)}px`;
    });

  return (
    <span
      ref={ref}
      // With no base style reset, a border style alone draws every side: the other sides need width 0.
      className="group/word relative cursor-help border-0 border-b-[1.5px] border-dotted border-group-1 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-group-1 print:static print:border-b-0"
      data-open={open || undefined}
      tabIndex={0}
      aria-describedby={hintId}
      onMouseEnter={place}
      onClick={() => {
        setOpen((o) => !o);
        place();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        setOpen((o) => !o);
        place();
      }}
    >
      {children}
      {/* On a desktop it shows on hover, on a phone when tapped (data-open); paper has no hints. */}
      <span
        ref={hintRef}
        id={hintId}
        role="tooltip"
        className="absolute top-[calc(100%+6px)] left-0 z-10 hidden w-max max-w-[min(260px,70vw)] rounded-lg bg-foreground px-[0.65rem] py-2 text-sm leading-[1.4] font-normal whitespace-normal text-background group-hover/word:block group-data-[open]/word:block print:hidden!"
      >
        <b>{script(word.word)}</b> — {word.translation}
        {word.note && <span className="mt-1 block opacity-80">{word.note}</span>}
      </span>
    </span>
  );
}
