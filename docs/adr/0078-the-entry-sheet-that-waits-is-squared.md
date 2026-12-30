# The entry sheet that waits is squared

The sheets of the entry that hold a form have plain paper and a narrow squared strip ([ADR 0077](0077-the-entry-keeps-squares-in-a-narrow-strip.md)). «Готовим урок» has no form: the person waits, and reads a title, one line and the names of the files. Its sheet is squared all over, with the red line of the margin, also under the text and also on a phone. The text stands on the lines: the space above it and the height of each line are a multiple of the 24 px square.

**Considered options:**

- To keep the narrow strip and put a box with squares on the waiting sheet. Rejected: the product owner approved a mockup with squares on the whole sheet and no box.

**Consequences:**

- `EntrySheet` has a `squared` look. With no `action` it has no form and no button.
- A part added to this sheet keeps a height of a multiple of 24 px, so the text under it stays on the lines.
