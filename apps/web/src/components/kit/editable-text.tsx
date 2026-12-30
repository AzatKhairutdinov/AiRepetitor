/** A text of a page that is changed where it stands: it looks like the text around it until the pointer or the focus is on it. */
import { cn } from "@/lib/utils.ts";

// The text and the field share one cell of a grid. The unseen text gives the cell its size, so the
// field is as wide and as high as its text.
const CELL_CLASS =
  "col-start-1 row-start-1 box-border min-w-0 px-1 py-0 whitespace-pre-wrap wrap-break-word";

/** A pasted text keeps to one paragraph. */
const oneParagraph = (text: string) => text.replace(/\s*[\r\n]+\s*/g, " ");

function EditableText({
  value,
  label,
  onChange,
  className,
}: {
  value: string;
  /** What the field holds: its name for a screen reader, and what an empty field shows. */
  label: string;
  onChange: (value: string) => void;
  /** The place of the field in its line, e.g. `grid` for a field as wide as its column. */
  className?: string;
}) {
  return (
    <span data-slot="editable-text" className={cn("inline-grid max-w-full min-w-0", className)}>
      <span aria-hidden="true" className={cn(CELL_CLASS, "invisible")}>
        {value || label}
      </span>
      <textarea
        rows={1}
        value={value}
        aria-label={label}
        placeholder={label}
        className={cn(
          CELL_CLASS,
          "m-0 h-full w-0 min-w-full resize-none overflow-hidden rounded-sm border-0 bg-transparent text-inherit [font:inherit] placeholder:text-muted-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        )}
        onChange={(event) => onChange(oneParagraph(event.target.value))}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
      />
    </span>
  );
}

export { EditableText };
