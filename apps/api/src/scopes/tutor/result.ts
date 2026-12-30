/** The answer of an operation of the cabinet: the value, or the status and reason of a refusal. */
export type TutorResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: 400 | 404; message: string };

export const done = <T>(value: T) => ({ ok: true, value }) as const;

export const refused = (status: 400 | 404, message: string) =>
  ({ ok: false, status, message }) as const;
