import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The names of tokens.css that tailwind-merge cannot guess: it would take "shadow-glass" for a colour.
const twMerge = extendTailwindMerge({
  extend: { theme: { radius: ["panel"], shadow: ["glass"], blur: ["glass"] } },
});

/** Joins class names and lets the last Tailwind utility win over an earlier one. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
