/** A name that starts with «Урок» and a number, in any letter case and with any spaces. */
const NUMBERED = /^\s*урок\s*(\d+)(.*)$/isu;

/** What may follow the number of a name that says nothing more: a dot or nothing. */
const NO_TOPIC = /^\s*\.?\s*$/u;

/**
 * The topic after the number: after a dot or a colon that does not stand directly before a digit,
 * or after a dash with a space on each side.
 */
const TOPIC = /^(?:\s*[.:](?!\d)|\s+\p{Pd}\s)\s*(\S.*?)\s*$/su;

/**
 * What a lesson shows for its number «Урок N» and its name, so that «Урок N» does not show twice:
 * `list` in the list of the lessons and in «Домашка», `heading` on top of the lesson and `line`
 * under it. A name that starts with «Урок» and another number, or goes on in another way, shows as
 * written.
 */
export function lessonNames(
  number: number | undefined,
  title: string,
): { list: string; heading: string; line?: string } {
  // A lesson that is not in the list of the lessons has no number.
  const heading = number === undefined ? "Урок" : `Урок ${number}`;
  const [, written, rest = ""] = NUMBERED.exec(title) ?? [];
  if (written === undefined)
    return { list: number === undefined ? title : `${heading}. ${title}`, heading, line: title };
  if (Number(written) === number) {
    if (NO_TOPIC.test(rest)) return { list: heading, heading };
    const topic = TOPIC.exec(rest)?.[1];
    if (topic) return { list: `${heading}. ${topic}`, heading, line: topic };
  }
  return { list: title, heading: title };
}
