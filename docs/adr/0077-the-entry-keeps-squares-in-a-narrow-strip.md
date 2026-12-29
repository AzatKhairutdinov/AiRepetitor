# The entry keeps the squares and the red line in a narrow strip

A signed-out person sees the closed notebook, then one sheet with «Создать аккаунт» or «Вход». Other screens stand on squared paper with red margins ([ADR 0065](0065-the-app-looks-like-a-school-notebook.md)). The sheet of the entry does not: its paper is plain, and only a narrow strip at the left has the squares and the red line. Text and fields never stand on the strip.

The sheet is a form that a person reads once and fills in. Squares under the text and inside the frames of the fields compete with them. The strip is enough to say that the sheet belongs to the notebook. A phone has no width to spare, so it has no strip.

**Considered options:**

- To use the squared paper of the other screens. Rejected: the mockup of the entry that the product owner approved has plain paper under the form.
- To change the sheet of the loading page and of «Добавить язык» too (`CentredPage`). Rejected: the change is about the entry only.

**Consequences:**

- The kit has a part for the sheet of the entry (`EntrySheet`) beside `CentredPage`. The later steps of the entry use it, with its step bar.
