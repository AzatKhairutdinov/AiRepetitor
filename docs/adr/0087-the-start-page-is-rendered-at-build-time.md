# The start page is rendered at build time and shown at the main address

A signed-out person who opens the main address sees a page about Bluepen. A signed-in person gets the app, as before. The task of this merge request asks for this. The page is in the `auth` web scope.

**Built.** `apps/web/start-page.html` is a second HTML entry of the web build. `startPagePlugin.ts` renders the page into it at build time, with its title, description and link tags. So a search engine, a messenger and a reader without scripts get all texts. Then the browser hydrates the same markup. To render, the plugin builds the page once more, for the server. That build gives each file the same address as the build for the browser, e.g. the small logo inside the markup, so React takes over the markup as it is.

**Shown.** The API reads the session on a GET or a HEAD of `/`, whatever the request accepts. A signed-out person gets the start page. A signed-in person gets the app. A failed read gives the app too: the app tries again and says what is wrong. The read does not renew the session, because its answer drops a new cookie. The answer has `Cache-Control: private, no-cache`, so the browser asks again after a sign-in or a sign-out. A read of the file at its own path gets the app. The development server follows the same rule.

**Public address.** The build does not know the address of the app. The page holds a mark, and the API writes `BETTER_AUTH_URL` over it.

**Texts.** All texts of the whole page are in `apps/web/src/scopes/auth/startTexts.ts`, also the texts of blocks that are not built yet.

**Photos.** Three cards of the page show a photo of the owner. The build takes `notebook.jpg`, `board.jpg` and `notes.jpg` from `apps/web/src/scopes/auth/start-photos/`, when they are there. A card with no file shows stripes, so a new photo needs one file and a build, and no code.

**Loading.** The start page imports no router, query client, lesson, trainer or team code. It loads React, the parts that it shows and the one stylesheet of the app. A shared chunk now holds only modules that the same entries use (`entriesAware`), so the start page does not get the modules of the app.

**Considered options:**

- Rejected: the start page as a screen of the app. A reader without scripts would get an empty page, and every visitor would load the app first.
- Rejected: rendering on each request. The page is the same for everybody, and the API would need React.
- Rejected: a plain HTML file written by hand. It could not use the parts and the colours of the app.

**Consequences:**

- A change of a text on the page needs a new build.
- `/` now costs one session read for a person with a session cookie.
- The API looks for the file at `/start-page`. If the web build does not have it, `/` gives the app.
