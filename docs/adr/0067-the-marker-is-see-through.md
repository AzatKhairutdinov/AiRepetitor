# The marker is see-through

The name of a topic in «Конспект» and «Учебник» was a heading like any other, with a thin line over it. The product owner chose a design where it stands on a band of yellow marker, and where the marker is a real marker: the squares of the paper show through it ([task](https://127.0.0.1:19173/tasks/046aa0c1-10f3-4216-8517-edc00d6385ac)).

**Two yellow strokes are see-through.** The marker (`--marker`) and the stroke of the main button (`--action-stroke`, `--action-hover`) have an alpha. The button is denser than the marker, so it still reads as a button. The progress bar and a focus outline keep the solid `--action`. No other colour is see-through, and there is still no blur and no shadow.

**Text stays readable.** A text on a stroke keeps a contrast of 4.5 or more over plain paper and over a line of its squares. `tokens.test.ts` mixes the colours and checks both, in both themes.

**Blue words on the dark marker are paler.** The blue of the dark theme reads too weakly on the marker. A blue word that stands on it takes `--brand-on-marker`: the same hue, paler in the dark theme. Away from the marker the blue does not change.

**A topic name stands on a band.** The band lies across both sheets, or across the one sheet of a narrow window. The name keeps to the left sheet and wraps there, so it does not cross the fold. In a retelling, which is one column, the name wraps in the column of the text. The thin line over a topic goes, also the one over the first rule of a topic in «Учебник», and «Учебник» no longer counts the rules of a topic.

**What this replaces:** in [ADR 0065](0065-the-app-looks-like-a-school-notebook.md), "no see-through panel" now leaves room for these two strokes. The rest of it holds.

**Considered options:**

- To keep the marker solid. Rejected: it would hide the squares and the fold under a band as wide as the notebook.
- To darken the marker in the dark theme until the old blue reads on it. Rejected: the marker would lose its colour.
- To draw the band in each screen. Rejected: «Конспект» and «Учебник» share one part, `SpreadTitle`.

**Consequences:**

- A new text on the marker or on the button needs its pair in `tokens.test.ts`.
- Paper prints the light colours as they are.
