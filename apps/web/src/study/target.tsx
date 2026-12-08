import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { DigestWord } from "../../../../libs/contract/src/client/api.schemas.ts";
import { latinToCyrillic } from "../serbian/transliterate.ts";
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

/** A word with its translation: on hover on a desktop, on tap on a phone. */
function WordHint({ word, children }: { word: DigestWord; children: React.ReactNode }) {
  const { script } = useContext(TargetContext);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  // A tap elsewhere or Escape closes a hint opened by tap.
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

  return (
    <span
      ref={ref}
      className="study-word"
      data-open={open || undefined}
      tabIndex={0}
      onClick={() => setOpen((o) => !o)}
    >
      {children}
      <span className="study-hint" role="tooltip">
        <b>{script(word.word)}</b> — {word.translation}
        {word.note && <span className="study-hint-note">{word.note}</span>}
      </span>
    </span>
  );
}
