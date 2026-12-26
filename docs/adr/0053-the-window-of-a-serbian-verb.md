# The window «Спряжение» of a Serbian verb

A Serbian verb with a full table has the button «Спряжение» in «Словарь» ([task](https://127.0.0.1:19173/tasks/b3e71241-ba42-447a-8329-fba22f10cddf)). [0046](0046-verb-forms-come-from-references.md) names the sources and the rules that make the table. [0048](0048-the-window-of-a-verb-table.md) says how the window works. This record says what the Serbian table and window add.

**One list of languages.** `scopes/textbook/verbLanguages.ts` names the rules of each language with tables. The job, «Словарь», the window, the examples and the tenses of the rules read it.

**Latin in the data.** The files and the saved tables have Latin letters. The screen changes them to the script that the Learner chose.

**The regular model** (`serbianPattern.ts`). The ending of the verb gives the model. A form that differs from it is red.

- `-ovati` and `-ivati` give `-ujem`. A verb on `-ivati` with `-ivam` follows `-ati`.
- `-nuti` gives `-nem`, `-sti` gives `-sem`, `-ati` gives `-am`, `-iti` and `-eti` give `-im`.
- The participle is the infinitive without `-ti` with `o, la, li, le`. A verb with no model for the present, such as `čuti`, has this model too.
- A verb on `-ći` has a model for the future only. So all its other forms are red.

**The «я» form.** The row follows the rule of 0048. A verb with no `se` shows `ja` and the form only when the form is red. A verb with `se` shows the form, such as `smejem se`.

**The same form in another tense.** The build takes a form of srLex more readily when Wiktionary has it too. The aorist, the imperfect and the passive participle of Wiktionary do not count. So the aorist `uspe` of `uspeti`, «to climb», does not replace its present `uspne`.

**Ekavian imperative.** srLex gives the imperative of some verbs on `-eti` in Ijekavian only, such as `uspij`. A fixed rule writes `uspej`.

**Ekavian partner.** Wiktionary often names the Ijekavian or Croatian partner first, such as `prenijeti` or `prihvaćati`. The build takes the Ekavian, Serbian spelling when Wiktionary also names it. A verb whose partner is only Ijekavian has no pair. The build writes no partner of its own (0046).

**Meanings with the same forms.** Wiktionary can give two entries that differ in the pair only. When the Tutor cannot pick one, the app saves the table with no pair. It does the same when the Tutor does not answer after the retries of the request, and asks again only after new files.

**Examples.** The window marks the participle of Perfekat and Potencijal, such as `radila` in `Juče sam radila.` The helper `sam` or `bih` can stand in another place of the sentence.

**Data.** `node scripts/build-verbs.ts --language sr` builds the files. A developer corrects a wrong form of srLex in `scripts/verb-corrections.sr.json`. The page `dictionary/credits` shows the credits of the language of the Profile.

**Considered options:**

- Cyrillic forms in the saved table. Rejected: the transliteration makes them at no cost.
- One saved form for each gender. Rejected: one line `radio/radila sam` is what the window shows.
- No button for two entries with the same forms. Rejected: the forms are sure, and only the pair is not.

**Consequences:**

- The Serbian files are a new operator step (`README.md`, section «Verb forms»).
- A form that the fixed rule or srLex gets wrong stays until a developer adds it to the corrections.
