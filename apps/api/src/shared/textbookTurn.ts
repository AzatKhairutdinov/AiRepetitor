// Which Material holds or waits for the Textbook edit of its Profile: the queue of the edits
// (orchestration) gives out turns by it, and a fix of one rule («Здесь ошибка») stands back by it.
import { eq, or } from "drizzle-orm";
import { material } from "../db/schema.ts";

/**
 * The Material waits for its Textbook edit. A redo keeps the Textbook status of the old lesson,
 * so its own state says that it waits.
 */
export const waitsForTextbook = () =>
  or(eq(material.textbookStatus, "pending"), eq(material.redoState, "editing"));
