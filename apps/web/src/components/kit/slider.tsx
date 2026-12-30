/** A slider for a whole number, with its name and its value in words above it. */
import { type ComponentProps, useId } from "react";

function Slider({
  label,
  valueText,
  onValueChange,
  ...props
}: Pick<ComponentProps<"input">, "min" | "max" | "step"> & {
  label: string;
  value: number;
  /** The value with its unit, e.g. «4 класса»: a screen reader says it for the number. */
  valueText: string;
  onValueChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div data-slot="slider" className="min-w-0">
      <div className="flex justify-between gap-4">
        <label htmlFor={id} className="min-w-0">
          {label}
        </label>
        {/* A screen reader hears the value from the slider itself. */}
        <span aria-hidden="true" className="font-bold whitespace-nowrap">
          {valueText}
        </span>
      </div>
      <input
        {...props}
        id={id}
        type="range"
        aria-valuetext={valueText}
        onChange={(event) => onValueChange(Number(event.target.value))}
        className="m-0 box-border h-11 w-full cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      />
    </div>
  );
}

export { Slider };
