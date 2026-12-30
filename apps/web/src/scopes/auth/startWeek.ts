/** The count of the calculator for a tutor: what the lessons of one week take, in words. */
import { START_TEXTS } from "./startTexts.ts";

const plural = new Intl.PluralRules("ru");

/** The number with the form of its noun; the forms are for 1, 2 to 4, and 5 or more. */
function counted(count: number, [one, few, many]: string[]) {
  const form = plural.select(count);
  return `${count} ${form === "one" ? one : form === "few" ? few : many}`;
}

/** Minutes as hours and minutes, e.g. «1 ч 20 мин», «2 ч», «40 мин». */
function duration(total: number) {
  const { hourShort, minuteShort } = START_TEXTS.tutor;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return [hours && `${hours} ${hourShort}`, (minutes || !hours) && `${minutes} ${minuteShort}`]
    .filter(Boolean)
    .join(" ");
}

/** The words of the three sliders, the three times and the share of the second bar in percent. */
export function tutorWeek({ classes, lessonsPerWeek, minutes }: typeof START_TEXTS.tutor.start) {
  const { tutor } = START_TEXTS;
  const lessons = classes * lessonsPerWeek;
  const now = lessons * minutes;
  // With the product a lesson takes only the check of its ready draft.
  const withProduct = lessons * tutor.draftMinutes;
  return {
    classes: counted(classes, tutor.classForms),
    lessonsEach: `${counted(lessonsPerWeek, tutor.lessonForms)} ${tutor.perWeek}`,
    // The slider goes in steps of 5, so one form fits every number.
    minutesEach: `${minutes} ${tutor.minutes}`,
    now: duration(now),
    withProduct: duration(withProduct),
    // A check longer than the lesson work of now saves nothing.
    saved: duration(Math.max(0, now - withProduct)),
    share: Math.min(100, (withProduct / now) * 100),
  };
}
