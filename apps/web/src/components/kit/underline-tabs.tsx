/** Tabs inside a page, e.g. the tasks of a homework: a hand-drawn blue line under the current one. */
import { Button } from "../ui/button.tsx";
import { Tick, Wave } from "./drawn.tsx";

function UnderlineTabs({
  label,
  tabs,
  value,
  onChange,
}: {
  /** The accessible name of the row. */
  label: string;
  tabs: readonly { id: string; name: string; done?: boolean }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      data-slot="underline-tabs"
      className="flex flex-wrap gap-x-4 gap-y-1 spread:gap-x-7"
    >
      {tabs.map((tab) => (
        <Button
          key={tab.id}
          type="button"
          variant="underline"
          size="underline"
          aria-pressed={tab.id === value}
          onClick={() => onChange(tab.id)}
        >
          {tab.name}
          {tab.done && <Tick label="Сделано" />}
          {tab.id === value && (
            <Wave className="absolute bottom-1 left-0 w-full text-primary print:hidden" />
          )}
        </Button>
      ))}
    </div>
  );
}

export { UnderlineTabs };
