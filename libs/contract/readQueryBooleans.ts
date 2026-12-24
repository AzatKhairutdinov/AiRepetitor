// Hand-written, not generated: `orval.config.ts` puts it before the check of a query with a boolean.

/**
 * A query value arrives as text. Reads "true" and "false" as booleans and leaves any other value to
 * the check, which refuses it. `z.coerce.boolean` would read the text "false" as true.
 */
export function readQueryBooleans(query: unknown) {
  return Object.fromEntries(
    Object.entries(query as Record<string, unknown>).map(([name, value]) => [
      name,
      value === "true" ? true : value === "false" ? false : value,
    ]),
  );
}
