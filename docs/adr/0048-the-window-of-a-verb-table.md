# The window «Спряжение» shows a ready table

A Spanish verb with a ready table has the button «Спряжение» in «Словарь» ([task](https://127.0.0.1:19173/tasks/c667922b-5f9c-4ee5-a905-71b36354988e)). This record says how the app fills the window. The tables are those of [0047](0047-the-app-stores-a-table-for-each-verb.md).

**Read only.** The window reads the saved record. No model writes a form. A verb with no ready table has no button and no message.

**Red forms.** A form is red when it differs from the form of the regular model of its verb (`scopes/textbook/spanishPattern.ts`). The model applies the endings of -ar, -er or -ir and the usual accent marks. The app compares the two forms letter by letter. So a change of spelling or of stress is red, for example `busqué`, `envío` or `leído`.

**Persons.** Each tense has six persons, with vosotros. The imperative has five. A form that does not exist has no line.

**The «я» form.** A verb with a ready table takes the «я» form of its row from the table, also when the app saved another form before. As before, a regular verb with no «se» shows no form. The row and the window have one rule of red: the form of a verb with «se» that follows the model, such as `me levanto`, is not red. A verb with no ready table keeps its row, with the saved form in red.

**Credits.** The window shows a short sentence for each source of the table, when the licence asks. The full credits and licences are on a page of their own. It shows the text that the build command stored with the forms.

**Considered options:**

- A mark for each red form, saved with the table. Rejected: a change of the model would need all tables built again.
- A list of irregular verbs. Rejected: it cannot say which form of a verb is irregular.
- The full licences in the window. Rejected: they are too long for it.

**Consequences:**

- A mistake of the regular model shows a form in the wrong colour. The form itself stays right.
- Another language needs its own regular model before its verbs can have the window.
