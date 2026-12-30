# The drawings of the start page are code

The start page has two drawings by the pen of the app: a cartoon of about 12 seconds on the first screen, and a graph of progress in the block after it. The task of this merge request asks for this.

**Drawn in code.** Both are SVG that our code makes. The cartoon is a pure function of time (`startCartoonArt.ts`), so it can stop at any moment, e.g. for a picture test or for a visitor who asks for less motion. `handDrawn` of `doodle-art.ts` draws any shape by the shaky hand of ADR 0076.

**One thickness.** Every pen line of the two drawings is 1.4 px on the screen, as a doodle line, at every width (`vector-effect="non-scaling-stroke"`). The labels of the graph stand outside the part that shrinks, so their letters keep 14 px.

**Loading.** The code of the cartoon is a chunk of its own. It loads after the page shows, so the headline and the button do not wait for it. The built HTML keeps the place of the drawing. The graph is in the built HTML, with its labels and description.

**Considered options:**

- Rejected: a video or an animated image. It needs one file for each theme, its lines get thin on a phone, and it cannot stand at a chosen moment.
- Rejected: an animation library. The drawing needs no more than one picture as a function of time.

**Consequences:**

- A change of the cartoon is a change of code, and its pictures for the tests change with it.
- The drawn person is a part of the start page only.
