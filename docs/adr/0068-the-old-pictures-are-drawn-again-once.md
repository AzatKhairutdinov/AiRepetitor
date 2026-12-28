# The old pictures are drawn again once, in a thick blue pen

The pictures of «Выберите картинку» looked foreign to the notebook: thin lines, dense hatching and a grey square behind the drawing. The approved design draws them with a thick blue pen line, a few details, natural proportions and one flat pale blue shade ([task](https://127.0.0.1:19173/tasks/d500399b-24fa-4793-be6b-6c40e2814b37)). The thing that the word names is the largest and clearest. The drawing service, its price and the check stay.

**One redraw.** The migration that makes the table `picture_redraw` writes one row for each picture that has a file. No later picture gets a row, so the redraw happens once. It is the last of the one-time jobs, and it also takes a picture that no word uses now. A picture that still waits for its first check is checked first, also with no word.

**The old picture stays until the new one passes.** The new drawing has its own key, kept in the row. When it passes the check, the picture takes that key and the old file stays in storage, because a task given before signs its link from the old key. A failed drawing is deleted. With no passing drawing the old picture stays for good.

**Limits.** At most 3 drawings and $0.005 for one picture, and $1.20 for all pictures together. Before a call, one statement takes its highest price from the row and checks all three limits. A refused call gives back what it took. A row that has a file is checked, not drawn again, also after a restart. After each start of the app a row is tried at most three times. The limit of a word (ADR 0030) does not count the redraw.

**Costs.** A Material of a word of the picture pays, as for the first drawing. With no such word, the call is counted only in the row and a log line says it.

**The display is in the browser.** The stored file stays the JPEG that the service answers, and the check sees that file. `DrawnPicture.tsx` reads its pixels and paints the lines, the shade and the paper inside the drawing with the colours of the theme. The white round the drawing is see-through, so the squares of the sheet show there. An old picture that stays is shown the same way.

**What this replaces:** in [ADR 0030](0030-pictures-of-meanings-drawn-ahead.md) a passed picture is final. This one redraw draws such pictures again. After it, they are final as before.

**Considered options:**

- To set the old pictures back to waiting. Rejected: the exercises would lose their pictures at once.
- To draw again in the normal job, within the limit of the word. Rejected: that money is partly spent, and the old file has to stay until the new one passes.
- To recolour the pictures on the server. Rejected: it needs an image library and a file for each theme.

**Consequences:**

- A meaning can keep its old drawing style for good.
- The old files stay in storage, also those that no picture names now.
- A later change of style needs its own decision: this redraw does not repeat.
