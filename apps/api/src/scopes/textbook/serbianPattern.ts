// The regular model of a Serbian verb: the forms that its ending gives when the verb follows the
// rule (ADR 0048, 0053). A stored form that differs does not follow the rule, such as «pišem», and
// the window «Спряжение» shows it in red. The model is also the table of a verb on «-irati» that the
// sources lack (ADR 0046).
import { type SerbianCells, emptySerbianCells } from "@airepetitor/formats/verbs";

/** The endings of the present and of the imperative after one stem. */
interface Endings {
  present: string[];
  imperative: string[];
}

const A: Endings = {
  present: ["am", "aš", "a", "amo", "ate", "aju"],
  imperative: ["aj", "ajmo", "ajte"],
};
const I: Endings = {
  present: ["im", "iš", "i", "imo", "ite", "e"],
  imperative: ["i", "imo", "ite"],
};
// «verovati»: «verujem».
const UJ: Endings = {
  present: ["ujem", "uješ", "uje", "ujemo", "ujete", "uju"],
  imperative: ["uj", "ujmo", "ujte"],
};
// «krenuti»: «krenem».
const NU: Endings = {
  present: ["nem", "neš", "ne", "nemo", "nete", "nu"],
  imperative: ["ni", "nimo", "nite"],
};
// «tresti»: «tresem».
const S: Endings = {
  present: ["sem", "seš", "se", "semo", "sete", "su"],
  imperative: ["si", "simo", "site"],
};

const CLITICS = ["ću", "ćeš", "će", "ćemo", "ćete", "će"];

/**
 * The future by the rule: «radiću», «ješću» of a verb on «-sti», and two words for a verb on «-ći»,
 * such as «ići ću».
 */
export function regularFuture(verb: string): string[] {
  if (verb.endsWith("ći")) return CLITICS.map((clitic) => `${verb} ${clitic}`);
  const stem = verb.slice(0, -2).replace(/s$/, "š");
  return CLITICS.map((clitic) => `${stem}${clitic}`);
}

/** The stem and the endings of the present; none for a verb with no rule for them, as «ići». */
function model(verb: string, ja: string): [string, Endings] | undefined {
  // A verb on «-ivati» follows one of two rules: «pokazujem», «plivam».
  const uj = /(?:ova|iva)ti$/.test(verb) && !(verb.endsWith("ivati") && ja.endsWith("ivam"));
  if (uj) return [verb.slice(0, -5), UJ];
  if (verb.endsWith("nuti")) return [verb.slice(0, -4), NU];
  if (verb.endsWith("sti")) return [verb.slice(0, -3), S];
  if (verb.endsWith("ati")) return [verb.slice(0, -3), A];
  if (verb.endsWith("iti") || verb.endsWith("eti")) return [verb.slice(0, -3), I];
  return undefined;
}

/**
 * The forms of a verb that follows the rule of its ending. `ja` is the present of «я» that the verb
 * has. A verb on «-ći» has no rule but for the future: its other cells are not known. A verb on
 * another ending with no rule for the present, such as «čuti», has the future and the participle.
 */
export function regularCells(verb: string, ja = ""): SerbianCells {
  const cells = emptySerbianCells();
  cells.future = regularFuture(verb);
  if (!verb.endsWith("ći"))
    cells.participle = ["o", "la", "li", "le"].map((ending) => `${verb.slice(0, -2)}${ending}`);
  const found = model(verb, ja);
  if (!found) return cells;
  const [stem, endings] = found;
  cells.present = endings.present.map((ending) => `${stem}${ending}`);
  cells.imperative = endings.imperative.map((ending) => `${stem}${ending}`);
  return cells;
}
