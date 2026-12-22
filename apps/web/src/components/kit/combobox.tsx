/** A search field that suggests rows while the reader types; a key, a click or a tap chooses one. */
import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";
import { Input } from "../ui/input.tsx";
import { Label } from "../ui/label.tsx";
import { Text } from "../ui/text.tsx";
import { glassClass } from "./glass.tsx";

/** What a key changes in the list. Nothing for a key that the field handles itself. */
function comboboxKey(
  key: string,
  { open, active, count }: { open: boolean; active: number; count: number },
): { open?: boolean; active?: number; choose?: number; clear?: true } | undefined {
  if (key === "Escape") return open ? { open: false } : { clear: true };
  if (key === "Enter") return open && count > 0 ? { choose: active } : undefined;
  if ((key !== "ArrowDown" && key !== "ArrowUp") || count === 0) return undefined;
  const step = key === "ArrowDown" ? 1 : -1;
  // A closed list opens at its first row, or at its last one from below.
  if (!open) return { open: true, active: step === 1 ? 0 : count - 1 };
  return { active: (active + step + count) % count };
}

const popupClass = "absolute top-full z-20 w-full";
const listClass = cn(
  glassClass,
  "mx-0 mt-2 mb-0 box-border w-full list-none rounded-panel p-2 text-foreground",
);
const rowClass = "flex items-baseline justify-between gap-4 rounded-xl px-3 py-2";

function Combobox({
  label,
  placeholder,
  value,
  onValueChange,
  options,
  onChoose,
  empty,
  className,
}: {
  label: string;
  placeholder?: string;
  value: string;
  onValueChange: (value: string) => void;
  /** The rows that the typed text suggests; the screen picks them. */
  options: { id: string; label: ReactNode; hint?: ReactNode }[];
  onChoose: (id: string) => void;
  /** Shown when the typed text suggests nothing. */
  empty: string;
  className?: string;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [marked, setMarked] = useState(0);
  const active = Math.min(marked, Math.max(options.length - 1, 0));
  const typed = open && value.trim() !== "";
  const listed = typed && options.length > 0;

  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    setOpen(false);
    onChoose(option.id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // While an input method composes a character (Japanese, Chinese), the keys are its own.
    if (event.nativeEvent.isComposing) return;
    const change = comboboxKey(event.key, { open: typed, active, count: options.length });
    if (!change) return;
    event.preventDefault();
    if (change.open !== undefined) setOpen(change.open);
    if (change.active !== undefined) setMarked(change.active);
    if (change.choose !== undefined) choose(change.choose);
    if (change.clear) onValueChange("");
  };

  return (
    <div className={className}>
      <Label htmlFor={id} className="mb-1.5 block">
        {label}
      </Label>
      <div className="relative">
        <Input
          ref={field}
          id={id}
          type="search"
          role="combobox"
          aria-expanded={listed}
          aria-controls={listed ? listId : undefined}
          aria-activedescendant={listed ? `${id}-${active}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={placeholder}
          className={cn(glassClass, "h-13 appearance-none rounded-full px-5 text-base")}
          value={value}
          onChange={(event) => {
            onValueChange(event.target.value);
            setMarked(0);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
        />
        {listed && (
          <div className={popupClass}>
            <ul id={listId} role="listbox" aria-label={label} className={listClass}>
              {options.map((option, i) => (
                <li
                  key={option.id}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={cn("cursor-pointer rounded-xl", i === active && "bg-glass-strong")}
                  onMouseMove={() => setMarked(i)}
                  // The focus stays in the field, so the list is still there for the click.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    choose(i);
                    // On a phone the on-screen keyboard would hide the choice.
                    field.current?.blur();
                  }}
                >
                  <span className={cn(rowClass, i === active && "bg-primary/12 text-primary")}>
                    <span className="min-w-0 font-semibold wrap-break-word">{option.label}</span>
                    <span className="min-w-0 text-right text-sm wrap-break-word">
                      {option.hint}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {/* It is there from the start, so a screen reader hears the text that comes into it. */}
        <div role="status" className={popupClass}>
          {typed && options.length === 0 && (
            <div className={cn(listClass, "p-4")}>
              <Text>{empty}</Text>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export { Combobox, comboboxKey };
