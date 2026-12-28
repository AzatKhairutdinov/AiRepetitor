/** A drop list under a heading or a word, e.g. the lessons or the topics of a lesson: full names, a hint and a search. */
import { Fragment, useState } from "react";
import type * as React from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils.ts";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx";
import { Text } from "../ui/text.tsx";
import { Wave } from "./drawn.tsx";

/** A list with more rows than this has a search box. */
const SEARCH_ABOVE = 12;

interface PickerItem {
  id: string;
  /** The full name; a long one wraps. */
  label: string;
  /** A short note at the end of the row, e.g. «3 темы». */
  hint?: string;
  /** The heading of the group. The items of one group follow each other. */
  group?: string;
  /** The row of what is on the screen. */
  current?: boolean;
  /** The address the row leads to. Without it a choice only calls `onChoose`. */
  to?: string;
}

/** Without accents and case, so «uber» finds «über». */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLocaleLowerCase();

function filterItems(items: readonly PickerItem[], query: string): readonly PickerItem[] {
  const sought = plain(query.trim());
  if (!sought) return items;
  return items.filter((item) => plain(`${item.label} ${item.hint ?? ""}`).includes(sought));
}

/** The items with the same group, one after another. */
function grouped(items: readonly PickerItem[]) {
  const groups: { title?: string; items: PickerItem[] }[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && last.title === item.group) last.items.push(item);
    else groups.push({ title: item.group, items: [item] });
  }
  return groups;
}

function Row({ item, onChoose }: { item: PickerItem; onChoose?: (id: string) => void }) {
  const content = (
    <>
      <span className="min-w-0 wrap-break-word">{item.label}</span>
      {item.hint && (
        // The muted colour is too pale on the marker of the current row in the dark theme.
        <Text as="span" variant={item.current ? "small" : "muted"} className="shrink-0">
          {item.hint}
        </Text>
      )}
    </>
  );
  const props = {
    "aria-current": item.current ? ("true" as const) : undefined,
    onClick: () => onChoose?.(item.id),
  };
  return item.to === undefined ? (
    <Button type="button" variant="row" size="row" {...props}>
      {content}
    </Button>
  ) : (
    <Button asChild variant="row" size="row">
      <Link to={item.to} {...props}>
        {content}
      </Link>
    </Button>
  );
}

/** The rows of a drop list, with a search box above more than 12 of them. */
function PickerList({
  items,
  onChoose,
}: {
  items: readonly PickerItem[];
  onChoose?: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const found = filterItems(items, query);
  return (
    <div data-slot="picker-list">
      {items.length > SEARCH_ABOVE && (
        <div className="border-b border-border px-4">
          <Input
            type="search"
            variant="line"
            aria-label="Найти в списке"
            placeholder="Найти"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}
      <div data-slot="picker-rows" className="relative max-h-[min(25.5rem,55vh)] overflow-y-auto">
        {grouped(found).map((group, i) => (
          <Fragment key={i}>
            {group.title && !query && (
              <Text variant="muted" className="px-4 pt-3.5 pb-1 font-semibold">
                {group.title}
              </Text>
            )}
            <ul className="m-0 list-none p-0">
              {group.items.map((item) => (
                <li key={item.id}>
                  <Row item={item} onChoose={onChoose} />
                </li>
              ))}
            </ul>
          </Fragment>
        ))}
        {found.length === 0 && (
          <Text variant="muted" className="px-4 py-3">
            Ничего не найдено
          </Text>
        )}
      </div>
    </div>
  );
}

/** Opens the list at the current row, with the focus in the search box or on that row. */
function focusList(event: Event) {
  const list = event.currentTarget as HTMLElement;
  const rows = list.querySelector<HTMLElement>('[data-slot="picker-rows"]');
  const current = list.querySelector<HTMLElement>('[aria-current="true"]');
  const target =
    list.querySelector<HTMLElement>("input") ??
    current ??
    list.querySelector<HTMLElement>("a, button");
  if (!target) return;
  event.preventDefault();
  if (rows && current) rows.scrollTop = current.offsetTop - rows.clientHeight / 3;
  target.focus({ preventScroll: true });
}

function Picker({
  items,
  onChoose,
  size = "picker",
  wave = true,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "size" | "onClick"> & {
  items: readonly PickerItem[];
  onChoose?: (id: string) => void;
  /** `title` for a heading of the page. */
  size?: "picker" | "title";
  wave?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="picker"
          size={size}
          className={cn("group/picker", className)}
          {...props}
        >
          <span className="min-w-0 wrap-break-word">{children}</span>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-4 shrink-0 group-aria-expanded/picker:rotate-180 print:hidden"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m5 9 7 7 7-7" />
          </svg>
          {wave && <Wave className="absolute bottom-0 left-0 w-[calc(100%-1.5rem)] print:hidden" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-117" onOpenAutoFocus={focusList}>
        <PickerList
          items={items}
          onChoose={(id) => {
            setOpen(false);
            onChoose?.(id);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

export { Picker, PickerList, filterItems };
