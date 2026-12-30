# Pen doodles on the entry

The entry gets the pen doodles of the working screens ([ADR 0076](0076-quiet-pen-doodles-on-the-working-screens.md)). The doodle code grows by the drawings of the approved mockups of the entry. The task of this merge request asks for this.

**Where.** On a computer, «Создать аккаунт» or «Вход», the language step and the files step have a drawing in the left strip: hatched squares, loops and up to three small figures. A figure that finds no room is left out. A phone has no strip, so these sheets have a small drawing at the bottom, only while the place under the content is free. It is wider than the phone, and its left side is cut off. The first two pages of the example have the quiet doodles of the working screens in the strip, and nothing on a phone. The task of the example has none.

**Waiting.** «Готовим урок» has no doodle beside one: the squares of the sheet are hatched one after another, row by row, under the names of the files. The first row takes about 2 seconds, then one square comes each 0.3 seconds. With reduced motion all squares stand at once. The product owner approved this mockup on 2026-12-29.

**Squares.** The part measures the sheet and puts each hatched square on a square of the sheet. It takes 14 rows and up to 17 columns, or the free columns of a phone.

**The day.** Each entry step has its own number in the seed of ADR 0076, so a step keeps one drawing all day.

**Considered options:**

- To place the hatching by the height of the text above it. Rejected: a long file name that wraps can move the hatching off the squares.
- To give each square its own delay in CSS. Rejected: that needs an inline style or a class for each square.
- To show a drawing in the narrow space beside the fields of a phone. Rejected: a phone shows no drawing in a margin, and text must not stand on one.

**Consequences:**

- An entry step gives `EntrySheet` its doodles, with a number of its own.
- The squared sheet is a positioned box, so the hatching can measure itself from it.
