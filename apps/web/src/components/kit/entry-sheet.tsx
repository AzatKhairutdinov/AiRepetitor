/** The sheet of the entry on the dark cover: a title, framed fields, one yellow button and, on a step, «n из N»; squared for a step that waits. */
import type * as React from "react";
import { cn } from "@/lib/utils.ts";
import { Button } from "../ui/button.tsx";
import { Field, FieldError, FieldLabel } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { Text } from "../ui/text.tsx";
import { Logo } from "./logo.tsx";

/** A framed field with its name above it and, under it, what is wrong with it. */
function EntryField({
  id,
  label,
  problem,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "variant"> & {
  id: string;
  label: string;
  problem?: string;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        variant="entry"
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-problem` : undefined}
        {...props}
      />
      {problem && <FieldError id={`${id}-problem`}>{problem}</FieldError>}
    </Field>
  );
}

/** Where the person is among the steps of the entry, with the way back. */
function StepBar({ n, of, onBack }: { n: number; of: number; onBack?: () => void }) {
  return (
    <div data-slot="step-bar" className="-mt-4 mb-4 flex min-h-11 items-center gap-4">
      {onBack && (
        <Button type="button" variant="link" size="flush" onClick={onBack}>
          Назад
        </Button>
      )}
      <div role="img" aria-label={`Шаг ${n} из ${of}`} className="flex flex-1 gap-2">
        {Array.from({ length: of }, (_, i) => (
          <span
            key={i}
            className={cn("h-1 flex-1 rounded-sm", i < n ? "bg-primary" : "bg-border")}
          />
        ))}
      </div>
      <Text as="span" variant="muted">
        {n} из {of}
      </Text>
    </div>
  );
}

function EntrySheet({
  title,
  lead,
  step,
  action,
  busy,
  problem,
  onSubmit,
  below,
  cover,
  squared,
  doodles,
  children,
}: {
  /** The heading of the sheet. */
  title: string;
  /** A line under the heading. */
  lead?: string;
  /** The step among the steps of the entry; «Назад» shows with `onBack`. */
  step?: React.ComponentProps<typeof StepBar>;
  /** The words of the one button, which sends the form. A sheet with no button has no form. */
  action?: string;
  /** The button waits for the answer. */
  busy?: boolean;
  /** What went wrong with no field to blame. It shows above the button. */
  problem?: string;
  /** The form shows no message of the browser, so the screen checks the fields here. */
  onSubmit?: React.ComponentProps<"form">["onSubmit"];
  /** What stands under the button, e.g. a link. */
  below?: React.ReactNode;
  /** The notebook cover over the sheet; the sheet takes no focus under it. */
  cover?: React.ReactNode;
  /** Squares on the whole sheet and the red line, also on a phone; the other steps keep a strip. */
  squared?: boolean;
  /** The doodles of the day on the sheet. */
  doodles?: React.ReactNode;
  /** The fields. */
  children: React.ReactNode;
}) {
  return (
    <main
      data-slot="entry-sheet"
      className="box-border flex min-h-svh flex-col items-center gap-2 pt-4 sm:p-6"
    >
      <Logo tone="cover" className="h-12" />
      <div className="relative flex w-full grow flex-col sm:max-w-140 sm:grow-0">
        <div
          data-slot="entry-page"
          inert={Boolean(cover)}
          className={cn(
            "box-border flex min-h-sheet grow flex-col text-card-foreground sm:min-h-168 sm:rounded-panel",
            squared
              ? "sheet-squared pt-12 pr-6 pb-6 pl-12 sm:pr-14 sm:pl-24"
              : "sheet-strip px-6 py-8 sm:py-12 sm:pr-14 sm:pl-26",
          )}
        >
          {step && <StepBar {...step} />}
          <Text as="h1" variant={squared ? "entryRuled" : "entry"}>
            {title}
          </Text>
          {lead && (
            <Text
              variant={squared ? "entrySubRuled" : "entrySub"}
              className={squared ? undefined : "mt-2"}
            >
              {lead}
            </Text>
          )}
          {action === undefined ? (
            <div className="mt-6 flex flex-col items-start gap-6">{children}</div>
          ) : (
            <form noValidate onSubmit={onSubmit} className="mt-8 flex flex-col gap-6">
              {children}
              {problem && <FieldError>{problem}</FieldError>}
              <Button type="submit" size="xl" className="mt-2 w-full" disabled={busy}>
                {action}
              </Button>
            </form>
          )}
          {below && <div className="mt-4 flex justify-center">{below}</div>}
          {doodles}
        </div>
        {cover}
      </div>
    </main>
  );
}

export { EntryField, EntrySheet };
