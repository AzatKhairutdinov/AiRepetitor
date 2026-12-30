# The person's device makes the PDF files, with pdfmake

«Скачать» gives «Словарь», a lesson or «Учебник» as a PDF file, and «Скачать всё» gives a whole notebook. The button is in the `lifecycle` web scope.

**Where.** The browser makes the file from the reads that the app already has, read again at each press. So a download costs nothing, needs no change of the API, and has the texts with all corrections.

**Library.** `pdfmake` (MIT, approved by the product owner on 2026-12-30). It lays out the pages: a list of contents with page numbers, blocks that stay on one page, tables, and real text to search and copy. The print of the browser gives no page numbers in a list of contents, no name of the file, and a different file in each browser. A server would do the work for each download.

**Loading.** The library and the fonts load at the first press, not with a page. A Web Worker makes the file, so the page keeps working. If the library fails in a worker, the page makes the file and «Готовим файл…» stays on screen.

**Fonts.** The scope holds three static TTF files of Onest from Google Fonts (400, 600 and 700) with their licence, `OFL.txt`. The screens use a variable font, and `pdfmake` cannot set a variable font at a weight. The files have all the letters of the font, not one set for each language: names and notes can hold letters of another language. A PDF file holds only the letters that it uses.

**Signs that Onest lacks.** Onest has no signs for most of the phonetic transcription (for example ɪ, ʃ, θ), and lessons of English and French have these sounds. A file must not show an empty box. So the scope also holds Noto Sans Regular (OFL, `NotoSans-OFL.txt`, about 550 KB), and `fonts.ts` gives it the runs of signs that Onest lacks. A letter and its marks take one font. A sign that neither font has is written with other signs (↔ as ←→, ⇒ as →, ✗ as ×, ∅ as Ø) or left out, for example an emoji. To draw the whole file with Noto Sans was not chosen: a file looks like the app, with Onest.

**Limits.**

- A Chinese, Japanese or Korean notebook has no «Скачать»: Onest has no signs for these languages.
- A file leaves out a sign that neither font has and that has no other writing in `fonts.ts`. The app shows it.
- A file takes the colours of the light theme from `tokens.css`, on white paper.
