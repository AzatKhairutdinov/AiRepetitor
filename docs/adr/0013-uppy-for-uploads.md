# The upload window uses Uppy core with its own view

The «Загрузить материал» window sent each file with its own `XMLHttpRequest` code. It had no retry and no cancel. A second try would have made a second Material. Now the window uses Uppy for the sending and keeps the look itself.

**Why Uppy core with our own view, not Dashboard:** Dashboard brings its own markup and CSS. They fight the tokens (Stone, Indigo, Onest) and the dark scheme, and the web rules forbid a screen with its own look ([ADR 0010](0010-web-base-and-style-rules.md)). The window is drawn with `Dialog`, `Button`, `Progress`, `Banner`, `Field` and `Input`. Uppy holds only the sending: queue, progress events, retry and cancel.

**Why `@uppy/aws-s3`, not `@uppy/xhr-upload` or `@uppy/tus`:** the API gives one signed PUT link per file. The S3 plugin sends such a link as it is and has the retry built in. `xhr-upload` would send a form to our own server; `tus` needs a tus server. We checked that the plugin accepts these links with multipart off (`shouldUseMultipart: false`). The plugin of Uppy 6 asks for a link through `signRequest`; the window answers with the link of the file it was asked for. The key of the request is the id of the file. The headers of the link, with its `Content-Type`, are sent as they are.

**Retry:** the plugin tries a failed request 3 more times, after 150, 300 and 600 ms, on a network error, 429 and 5xx. A 4xx error other than 429 is not tried again. Then the window shows one reason and one «Повторить». «Повторить» calls `retryAll` and goes on from the step that failed. It reuses the Material that exists, so no second Material is made ([fallbacks](../../.claude/rules/fallbacks.md)).

**Cancel:** «Отмена» calls `cancelAll` and, if the Material was already made, deletes it with the existing delete call. If the Learner cancels while the Material is being made, it is deleted when it arrives. No half-made Material stays in the list. If the delete fails, the window says so and «Отмена» tries again.

**The check of a file:** `checkFile` runs when the file is picked, in the window, not in Uppy's `onBeforeFileAdded`. A file that fails stays in the list with its reason and «Загрузить другой файл», and the other files still go. A hook that refuses the file would drop it from the list. Uppy gets only the files that passed.

**Loaded when needed:** `@uppy/core` and `@uppy/aws-s3` come through `import()` when the window opens, so they are not in the main code.

**Later:** multipart and resume after a network drop come with the multipart storage request. The plugin supports them; the window switches `shouldUseMultipart` on then. Paste, photo and voice build on this window.
