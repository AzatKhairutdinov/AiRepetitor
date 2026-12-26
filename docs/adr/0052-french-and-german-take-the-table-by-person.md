# French and German take the table by person

The button «Спряжение» now covers French and German verbs, with the table by person of a Spanish verb ([task](https://127.0.0.1:19173/tasks/cb8754ea-cfbb-485f-91f9-bd9da0b3239d)). On 2026-12-26 the owner narrowed the task to French and German only. [0046](0046-verb-forms-come-from-references.md) names the sources, the tenses and the shape of the window. This record says how the app applies them. The records 0047 to 0050 apply to these languages too, with the changes below.

**Languages with no button.** The app keeps them for lessons. Only the window is missing.

- Italian, Portuguese, Turkish, Japanese and Korean: 0046 gives each a window, but the owner left them for later (2026-12-26). The branch of the task first held the work for them (commit `53c88a04`).
- Chinese: a Chinese verb does not change its form, so a table would show the same word in each cell.
- Serbian is not part of this record. It has its own ([0053](0053-the-window-of-a-serbian-verb.md)).

**What the sources give.** The build command (`scripts/build-verbs.ts`) stores the simple tenses. The main source is Wiktionary. The second source is Lefff for French and Morphy for German, both through FreeLing. When the job builds a table (`scopes/textbook/personTable.ts`), fixed rules make the rest:

- The compound tenses, with the helper verb that the verb takes.
- The German future, and the imperative for «wir» and «Sie».
- The pronouns of a reflexive verb.

**No doubtful table.** Nobody in the team can check German or French by eye. So for these two languages, this record replaces the rule of 0046 that the main source wins where the two differ:

- Where the two sources give different forms for a cell, the verb gets no button. The Team page «Глаголы без таблицы» names the cell and both forms.
- It gets the button when a person puts the right form into `scripts/verb-corrections.<language>.json` and the files are built again.
- A line of that file is `{"verb", "row", "index", "right"}`, with the row and the number of the cell from the file `differences.<language>.tsv` of the build command. It applies to a cell where the two sources differ. With `"wrong"`, it applies to that form, also where they agree.

The two sources differ only in these cases:

- The two agree when one form is in both. Wiktionary often gives two forms of a cell, and the table takes the one that both have.
- A form of the second source agrees when any table of the verb in Wiktionary has it. So the weak and the strong forms of «wiegen» are no disagreement.
- A table with forms of two words, such as of a German verb with a separable prefix, is not compared and takes no form from the second source. Morphy joins the prefix to the verb. Its forms come from one source.
- A cell that Wiktionary marks as a form that does not exist is not compared.

A form that only one source gives is shown. A French verb that only Lefff has gets a table. A German verb that only Morphy has gets none, because nothing says whether its prefix is separable.

**Full tables only.** A verb gets the button only when its table has each form that exists. A form that does not exist has no line. A verb with a gap is on the Team page with what is missing.

**Red forms.** A form is red when the regular model of its verb gives another form (`scopes/textbook/personRegular.ts`). The model is the plain rule of the ending. So a change of spelling is red too, such as French «mangeons». A German imperative follows the rule with and without the «e», as «mach» and «mache».

**Examples.** A table shows an example on a passed tense only, as for Spanish. A German sentence splits a form such as «habe gekauft». The code looks for each word of the form and marks the longest one. The Methodologist gets the whole form, so it does not refuse the marked word as a part of it.

**The frequent verbs.** A test builds the sets of the 500 most frequent verbs of each language and lists each verb with a gap and each verb with a disagreement. Its data files are `frequentVerbs.<language>.json.gz`, from the lists that 0046 names. `scripts/build-verbs.ts --sample` writes them again.

| Language | Gaps                            | Disagreements                                                                                                                                                              |
| -------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| French   | `voilà`, which is not a verb    | `dire` (Impératif, vous: «dites» and «disez»), `inclure` (Participes, passé: «inclus» and «inclu»)                                                                         |
| German   | `weiterempfehlen`, `eingeweiht` | `führen` (Konjunktiv II, er: «führte» and «führe»), `gelten` (Imperativ, du: «gilt» and «gelte»), `fallen` and `entfallen` (Imperativ, du: «fall» and «gefallen», as such) |

In all verbs of the sources, 30 French and 44 German verbs have a disagreement.

**Known limits.**

- A German verb whose pronoun can be «mir», such as «sich vorstellen», gets no table: the saved word does not say which pronoun it takes. The list is in `personTable.ts`.
- A person must add each correction. Until then a common verb of the table above has no button.

**Considered options:**

- The form of the main source where the two differ, as 0046 says for Spanish. Rejected: nobody in the team can see that such a table is wrong.
- A table for a German verb that only Morphy has. Rejected: its forms of a separable verb would stand joined in a main clause.
- Forms of a reflexive verb from the reflexive entries of Wiktionary. Rejected: many reflexive verbs have no entry, and one fixed rule covers all. A verb that is only reflexive takes its forms from its entry, without the pronouns.

**Consequences:**

- The operator builds and loads the files of French and German after the merge (`README.md`, section «Verb forms»).
- The example and rule-tense jobs now ask the models about French and German verbs. The cost grows with the number of these verbs.
