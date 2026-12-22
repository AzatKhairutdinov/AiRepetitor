// What an answer does to a word: its level, its mistakes in a row and the day it comes back. Days are
// days of UTC. No database here.
import type { Level } from "./tasks.ts";

/** Days until a known word comes back: one step further with each session that has a right answer. */
const INTERVALS = [1, 3, 7, 14, 30];
/** After this many mistakes in a row the Learner forgot the word. */
const FORGOTTEN = 2;
const NEXT_LEVEL: Record<Level, Level> = { recognise: "build", build: "write", write: "write" };
const DAY = 86_400_000;

/** What `word_progress` keeps about one word. */
export interface Progress {
  level: Level;
  mistakes: number;
  intervalStep: number;
  dueAt: Date | null;
}

export const NEW_WORD: Progress = { level: "recognise", mistakes: 0, intervalStep: 0, dueAt: null };

export const startOfDay = (time: number) => time - (time % DAY);

/** In how many days from `today` the date is: 0 for today and for a date in the past. */
export const daysUntil = (today: number, date: Date | null) =>
  date ? Math.max(0, Math.round((date.getTime() - today) / DAY)) : 0;

/** The word after one answer about it. */
export function afterAnswer(
  word: Progress,
  answer: { correct: boolean; hinted: boolean; from: Level },
  /** What the earlier answers of the same session say about the word. */
  earlier: { failed: boolean; right: boolean },
  today: number,
): Progress {
  const after = (days: number) => new Date(today + days * DAY);
  if (!answer.correct) {
    const mistakes = word.mistakes + 1;
    const level = mistakes >= FORGOTTEN ? "recognise" : word.level;
    return { level, mistakes, intervalStep: 0, dueAt: after(1) };
  }
  // Right after a hint: no step up, and the word comes back tomorrow.
  if (answer.hinted) return { ...word, mistakes: 0, dueAt: after(1) };
  // The level of the task: the same answer does not move the word twice.
  const level = word.level === answer.from ? NEXT_LEVEL[answer.from] : word.level;
  const next = { ...word, level, mistakes: 0 };
  if (earlier.failed) return { ...next, dueAt: after(1) };
  // One session moves the date one step at most.
  if (earlier.right) return next;
  const intervalStep = Math.min(word.intervalStep + 1, INTERVALS.length);
  return { ...next, intervalStep, dueAt: after(INTERVALS[intervalStep - 1]!) };
}
