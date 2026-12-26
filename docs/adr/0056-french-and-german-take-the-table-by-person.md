# French and German take the table by person

The button «Спряжение» now covers French and German verbs, with the table by person of a Spanish verb ([task](https://127.0.0.1:19173/tasks/cb8754ea-cfbb-485f-91f9-bd9da0b3239d)). On 2026-12-26 the owner narrowed the task to French and German only. [0050](0050-verb-forms-come-from-references.md) names the sources, the tenses and the shape of the window. This record says how the app applies them. The records 0051 to 0054 apply to these languages too, with the changes below.

**Languages with no button.** The app keeps them for lessons. Only the window is missing.

- Italian, Portuguese, Turkish, Japanese and Korean: 0050 gives each a window, but the owner left them for later (2026-12-26). The branch of the task first held the work for them (commit `53c88a04`).
- Chinese: a Chinese verb does not change its form, so a table would show the same word in each cell.
- Serbian is not part of this record. It has its own ([0057](0057-the-window-of-a-serbian-verb.md)).

**What the sources give.** The build command (`scripts/build-verbs.ts`) stores the simple tenses. The main source is Wiktionary. The second source is Lefff for French and Morphy for German, both through FreeLing. When the job builds a table (`scopes/textbook/personTable.ts`), fixed rules make the rest:

- The compound tenses, with the helper verb that the verb takes, and with both genders of an agreeing French participle.
- The «-e» of a German «du» imperative.
- The German future, and the imperative for «wir» and «Sie».
- The pronouns of a reflexive verb. In the German imperative, the pronoun of a separable verb stands before the prefix, as «schließ dich an».

**No doubtful table.** Nobody in the team can check German or French by eye. So for these two languages, this record replaces the rule of 0050 that the main source wins where the two differ:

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

**Red forms.** A form is red when the regular model of its verb gives another form (`scopes/textbook/personRegular.ts`). The model is the plain rule of the ending. So a change of spelling is red too, such as French «mangeons». A German imperative follows the rule with and without the «e», as «mach» and «mache». A French verb in «-oir» or «-oire», such as «voir», has no model. All its forms are red.

**The «я» form in «Словарь».** The row of a verb with a ready table shows the «je» or «ich» form of the table, as `content/tutor/forms.md` says: «je vais», «ich freue mich». It shows the form only when the form is irregular, and always for a reflexive verb. A French verb that starts with «h» and has no pronoun shows none: the rules cannot tell «je» from «j'».

**The German helper verb.** Wiktionary names both «haben» and «sein» for many verbs, and the saved word does not say which one its meaning takes. So `personTable.ts` keeps three lists for such a verb ([task](https://127.0.0.1:19173/tasks/c3617073-d72f-48a3-b6df-288c8566e03e)):

- A verb whose main use takes «haben», as «bekommen» and «sitzen».
- A verb whose main use takes «sein», as «fahren» and «fliegen».
- A verb with both helpers in use, as «ziehen» and «treten». The table shows «habe / bin gezogen», and the head «haben / sein».

Each entry follows the dictionaries DWDS and Duden. A verb on no list gets no table. The Team page names it with the reason «приложение не уверено во вспомогательном глаголе». A reflexive verb always takes «haben».

**The German «du» imperative.** Wiktionary often gives the short form, as «richt ein», where a textbook gives «richte ein». The app adds the «-e» after a stem in «d», «t», «ig» or a consonant with «m» or «n», when the present «du» form keeps the vowel of the verb. So «tritt», «gilt» and «halt» stay. The app adds a letter only and never takes one away. Other short forms stay, as «mach». The verbs in «-ern» and «-eln» stay too: «steiger» and «steigere» are both standard.

**The two French genders.** A table is for a man and for a woman. Where the past takes «être» and the participle agrees, a cell shows both genders: «suis allé(e)», «sommes allé(e)s», and «êtes allé(e)(s)», because «vous» is one person or many. Where brackets would give a wrong word, the words stand in full: «assis / assise(s)», «dû / due», «dissous / dissoute». The participle above the tables does not change. Where the past takes «avoir», or «se» says «to whom», the participle does not agree.

A cell with two helpers or two genders stands for each of its forms. The code looks for each one in an example sentence, and the Tutor reads each one.

**Reflexive verbs.** The saved word does not say which pronoun a verb takes, or how its participle agrees. So the app keeps lists in the same file:

- A German verb gets a table only when it is on the list of verbs whose pronoun is surely «mich». So «sich vorstellen» and «sich verschaffen» get none, because their pronoun is or can be «mir».
- A French participle does not agree when «se» says «to whom», as in «ils se sont parlé» and «ils se sont permis».
- A French participle agrees only when the verb is on the list of verbs whose participle surely agrees, as «ils se sont levé(e)s». A participle in «s» or «x» changes in the feminine, so its verb is on a list too.
- Another French reflexive verb gets no table, such as «se dire», «se couper» and «se apprendre».

The Team page names such a verb with the reason «приложение не уверено в формах с возвратным местоимением».

**Examples.** A table shows an example on a passed tense only, as for Spanish. A German sentence splits a form such as «habe gekauft». The code looks for each word of the form and marks the longest one. The Methodologist gets the whole form, so it does not refuse the marked word as a part of it.

**The frequent verbs.** A test builds the sets of the 500 most frequent verbs of each language and lists each verb with a gap and each verb with a disagreement. Its data files are `frequentVerbs.<language>.json.gz`, from the lists that 0050 names. `scripts/build-verbs.ts --sample` writes them again.

The same test lists the verbs with no sure helper verb; none of the 500 is one. It also fails when:

- a German verb of the 500 that names both helpers shows another past than the test names;
- a «du» imperative that needs the «-e» has none;
- an agreeing French past with «être» has no feminine form, or a sentence with one of the genders is not found.

| Language | Gaps                            | Disagreements                                                                                                                                                              |
| -------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| French   | `voilà`, which is not a verb    | `dire` (Impératif, vous: «dites» and «disez»), `inclure` (Participes, passé: «inclus» and «inclu»)                                                                         |
| German   | `weiterempfehlen`, `eingeweiht` | `führen` (Konjunktiv II, er: «führte» and «führe»), `gelten` (Imperativ, du: «gilt» and «gelte»), `fallen` and `entfallen` (Imperativ, du: «fall» and «gefallen», as such) |

In all verbs of the sources, 30 French and 44 German verbs have a disagreement.

**Known limits.**

- A German reflexive verb that is not on the list gets no table, also when its pronoun is «mich». A person adds it to the list.
- A French reflexive verb that is on no list gets no table, also when its participle agrees. A person adds it to the list.
- A German verb that names both helpers and is on no list gets no table. A person adds it to a list.
- A verb with both helpers shows both for each meaning, also where one meaning takes one only.
- A person must add each correction. Until then a common verb of the table above has no button.

**Considered options:**

- The form of the main source where the two differ, as 0050 says for Spanish. Rejected: nobody in the team can see that such a table is wrong.
- A table for a German verb that only Morphy has. Rejected: its forms of a separable verb would stand joined in a main clause.
- Forms of a reflexive verb from the reflexive entries of Wiktionary. Rejected: many reflexive verbs have no entry, and one fixed rule covers all. A verb that is only reflexive takes its forms from its entry, without the pronouns.

**Consequences:**

- The operator builds and loads the files of French and German after the merge (`README.md`, section «Verb forms»).
- The example and rule-tense jobs now ask the models about French and German verbs. The cost grows with the number of these verbs.
