# The window shows an English verb as a row of forms and cards

An English verb with a full set of forms has the button «Спряжение» ([task](https://127.0.0.1:19173/tasks/d7340f7f-04d4-494e-b9ad-d8f9b3051346)). [0046](0046-verb-forms-come-from-references.md) names the sources and the shape of the window. This record says how the app applies them. The records 0047 to 0050 apply to English too, with the changes below.

**Sources.** The build command reads the headword line of each Wiktionary entry. It leaves out a form that Wiktionary marks as not in everyday use. A form that the entry lists as rare only does not exist. AGID fills a form that the entry lacks. AGID also gives a verb that Wiktionary lacks, such as `be`. Of two forms of one meaning, the app takes the one that AGID lists first.

**The row and the cards.** The row is the base form, the he/she/it form, the past, the past participle and the `-ing` form. A fixed rule makes each card from the row and the forms of `be`, `have` and `will` (`scopes/textbook/englishTable.ts`). The window has no table by person. A form that does not exist has no place in the row. A tense with no form has no card.

**Red forms.** A form of the row is red when the regular model gives another form. The model adds `-s`, or `-es` after `s`, `x`, `z`, `o`, `ch` and `sh`. It adds `-d` after `e`, else `-ed`, and it adds `-ing`. So a change of spelling is red, for example `tries`, `stopped` or `making`. In a verb of more words, such as `get up`, only the first word changes.

**«Словарь».** A verb shows its past and past participle, such as `went, gone`, when one of them is red. A verb with a ready table takes these forms from the table, also when the app saved another form before. A verb that follows the rule shows no form.

**Examples.** Each card of an English verb gets an example, passed or not. The job of [0050](0050-the-app-writes-an-example-for-each-passed-tense.md) writes it. The window leaves out a card that has no checked example yet. The code looks for a whole form of the card, such as `has gone`. The window marks the verb only, such as `gone`.

**Rule tenses.** The job of [0049](0049-the-app-records-the-tenses-of-each-rule.md) asks about English rules too.

**The frequent verbs.** A test builds the sets of the 500 most frequent English verbs. Its data file is `frequentVerbs.en.json.gz`, from the list that [0046](0046-verb-forms-come-from-references.md) names.

**Considered options:**

- The conjugation tables of Wiktionary. Rejected: few English entries have them, and the headword line has the same shape for each verb.
- A source for the forms of each card. Rejected: fixed rules make them from the row.

**Consequences:**

- The example job asks the models about more cards. The cost grows with the number of English verbs.
- A verb that only AGID has shows no credit line in the window. The full credits page has the AGID notice.
- A mistake of the regular model shows a form in the wrong colour. The form itself stays right.
