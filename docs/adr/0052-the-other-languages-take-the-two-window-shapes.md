# The other languages take the two window shapes

The button «Спряжение» now covers French, German, Italian, Portuguese, Turkish, Japanese and Korean ([task](https://127.0.0.1:19173/tasks/cb8754ea-cfbb-485f-91f9-bd9da0b3239d)). [0046](0046-verb-forms-come-from-references.md) names the sources, the tenses and the shape of each window. This record says how the app applies them. The records 0047 to 0050 apply to these languages too, with the changes below.

**Languages with no button.**

- Chinese: a Chinese verb does not change its form, so a table would show the same word in each cell.
- Serbian is not part of this record. 0046 gives it a button, and it is the work of its own task.

**What the sources give.** The build command (`scripts/build-verbs.ts`) stores the simple tenses of a language with a table by person. It stores the class of a Japanese verb and the base forms of a Korean verb. The fixed rules of the app make the rest when the job builds a table (`scopes/textbook/personTable.ts`, `scopes/textbook/rowTable.ts`):

- The compound tenses, with the helper verb that the verb takes.
- The German future, and the imperative for «wir» and «Sie».
- The pronouns of a reflexive verb.
- The forms and cards of a Japanese verb, from its class.
- The cards of a Korean verb, from its base forms. «안» stands after the noun of «N하다».
- A Turkish verb that no source has, and a Korean verb on «하다» or «되다» that no source has.

**Full tables only.** A verb gets the button only when its table has each form that exists. A form that does not exist has no line. A verb with a gap is on the Team page «Глаголы без таблицы» with what is missing.

**Red forms.** A form is red when the regular model of its verb gives another form (`scopes/textbook/personRegular.ts` for the tables by person). The model is the plain rule of the ending. So a change of spelling is red too, such as French «mangeons».

**Examples.** A table by person shows an example on a passed tense only. A row of forms shows it on each card with a checked example, and leaves out a card that has none yet, as for English ([0051](0051-the-window-shows-english-verbs-as-a-row-and-cards.md)). A German sentence splits a form such as «habe gekauft». The code looks for each word of the form and marks the longest one. A Japanese sentence has no spaces, so the code looks for the form as a part of the text.

**The frequent verbs.** A test builds the sets of the 500 most frequent verbs of each language and lists each verb with a gap. Its data files are `frequentVerbs.<language>.json.gz`, from the lists that 0046 names. `scripts/build-verbs.ts --sample` writes them again.

| Language   | Gaps | Which and why                                                                                                                            |
| ---------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| French     | 1    | `voilà`, which is not a verb                                                                                                             |
| German     | 2    | `weiterempfehlen`, `eingeweiht`                                                                                                          |
| Italian    | 1    | `dimmi`, an error of the list                                                                                                            |
| Portuguese | 0    |                                                                                                                                          |
| Turkish    | 0    | the rules make the verbs that the sources lack                                                                                           |
| Japanese   | 1    | `於く`, which JMdict does not give as a verb                                                                                             |
| Korean     | 15   | seven verbs have no request: the sources give none, and Korean often uses another verb, such as «드세요» for «먹다»; eight have no entry |

**Known limits.**

- A German verb whose pronoun can be «mir», such as «sich vorstellen», gets no table: the saved word does not say which pronoun it takes. The list is in `personTable.ts`.
- The German second source joins a separable prefix to its forms. So it fills no cell of a verb that can have one.
- UniMorph breaks the vowel harmony in the Turkish forms of necessity. The build reads none of them, and the rules make them.
- A Turkish verb that only the rules make can come from an error of a list. The app makes a table of each verb that the Tutor saves.

**Considered options:**

- A request form for a Korean verb by the regular rule when the sources give none. Rejected: the rule gives a wrong form for a verb with another honorific verb.
- Forms of a reflexive verb from the reflexive entries of Wiktionary. Rejected: many reflexive verbs have no entry, and one fixed rule covers all. A verb that is only reflexive takes its forms from its entry, without the pronouns.

**Consequences:**

- The operator builds and loads the files of the new languages after the merge (`README.md`, section «Verb forms»).
- The example and rule-tense jobs now ask the models about these languages. The cost grows with the number of their verbs.
- The licence of JMdict asks to load a new copy of its data at least once a month.
