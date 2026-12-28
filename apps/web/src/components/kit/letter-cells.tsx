/** A word written into one-letter cells, one field over them all. */
import { cn } from "@/lib/utils.ts";
import { Input } from "../ui/input.tsx";

function LetterCells({
  length,
  value,
  onChange,
  onEnter,
  label,
  wrong = [],
  disabled = false,
}: {
  /** The letters of the word. */
  length: number;
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
  /** The accessible name, e.g. «Слово, 5 букв». */
  label: string;
  /** The places of the wrong letters, from 0: they are red and struck through. */
  wrong?: readonly number[];
  disabled?: boolean;
}) {
  const letters = [...value];
  // The cell that takes the next letter; the last one when the word is full.
  const next = Math.min(letters.length, length - 1);
  return (
    <div data-slot="letter-cells" className="group/cells relative inline-flex max-w-full">
      {Array.from({ length }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          data-wrong={wrong.includes(i) || undefined}
          className={cn(
            // Up to nine cells fit the width of a phone; the sheet takes the rest of it.
            "-mr-[1.5px] box-border inline-flex h-12 w-[min(3rem,calc((100vw-60px)/9))] items-center justify-center border-[1.5px] border-foreground text-2xl font-semibold text-foreground",
            wrong.includes(i) && "text-destructive line-through",
            !disabled && i === next && "group-focus-within/cells:bg-marker",
          )}
        >
          {letters[i]}
        </span>
      ))}
      <Input
        aria-label={label}
        variant="cells"
        value={value}
        maxLength={length}
        disabled={disabled}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onEnter?.();
        }}
      />
    </div>
  );
}

export { LetterCells };
