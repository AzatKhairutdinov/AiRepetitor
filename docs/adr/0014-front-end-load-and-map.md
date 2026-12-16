# The front end loads in pieces, caches its files for a year, and the map is slow because of its own code

The owner asked for a faster front end: the first screen waited for one 2.4 MB file, every visit asked the server again for every file, and the page «Карта системы» was slow to open. Five changes answered it. This record gives the reason for each and the numbers before and after.

**Cache rule:** `apps/web/public/_headers` gives every file under `/assets/` `Cache-Control: public, max-age=31536000, immutable`. Vite puts a hash in each of these names, so a new release has new names and an old copy may stay for a year. The page `index.html` has no rule and keeps the default `max-age=0, must-revalidate`, so a release shows at once. `apps/web/src/headers.test.ts` fails when the rule is lost, when a rule reaches another path, or when the hashed files leave `/assets/`. The Workers static assets read the file; we wrote no serving code.

**Split by page:** each Team page (flows, map, costs, settings), the source text view, the material card and the textbook is a `React.lazy` import in the `routes.tsx` of its scope. Sign-in, the choice of profile and language, and the profile home stay in the first load. The shell and the Profile menu show «Загрузка…» while a page loads. `apps/web/src/main.test.ts` fails when one of these pages, or a heavy library (flow drawing, Markdown, the map), returns to the first load.

**Build options:** the build targets Chrome 123, Edge 123, Firefox 120 and Safari 17.5, which drops the fallback for `light-dark()` in the CSS (47,909 → 46,540 bytes). The JS did not change at any target we tried. React, the router and the query library are one `core` chunk, so a release fetches the small app chunk and keeps `core` in the browser cache. There is no source map option: Vite ships none by default, and a test keeps it so. The owner must confirm the browser list; the task did not name the browsers.

**Compression:** not changed. The app already answers with `Content-Encoding: gzip` (workerd), and the numbers below carry that. We tried Caddy `encode zstd gzip` on the build of 2026-12-16: `index-*.js` is 112,937 bytes with gzip level 6 and 116,746 with zstd, all text files together 1,536,187 and 1,545,908. zstd is not smaller, so `deploy/Caddyfile` has a comment and no `encode`.

**Cause of the map lag:** the code of the map, not the network. The `TeamMap` chunk is 2.76 MB (765 kB gzip): the prebuilt LikeC4 runtime is 1.47 MB of it, LikeC4 core 0.49 MB, Mantine 0.24 MB, the model of the 8 views 0.22 MB. The browser spends most of the open time running that module and drawing the first view. In a CPU profile of the open at 4x slowdown, the `TeamMap` chunk holds the most main-thread time (about half of it, 4.7 s of 10 s with the profiler on); the time to draw the map is the same on a warm cache as on a cold one (4.6 s against 4.9 s); and the browser's layout work is about 0.95 s. The download is not the limit. Panning is not slow: see the table. `LikeC4VitePlugin` has no option for fewer views or a smaller runtime. The page now starts the import when the Team menu or the link «Карта системы» gets the pointer or focus (`preloadTeamMap`), and `TeamMap` keeps the callbacks of `ReactLikeC4` stable. **No map feature was switched off.** Switching off search, the element details or the walkthrough would not remove the runtime, so it was not tried.

## Before and after

**Method.** The same method for both. Before is the build of commit `3481950`, after is the finished work (`a29db7c`). Each build was made with `vite build` and served as production serves it: `wrangler dev --local` with the settings of `wrangler.prod.toml`, the same Worker and the same `ASSETS` binding. A small proxy answered the session, the profile list and the Team flows list with fixed data and passed everything else through, so the files, headers and gzip are the real ones. Headless Chromium (Playwright) opened each page in a fresh context (cold cache), then opened it again in the same context (warm cache). Seven runs each (five for the opens from the Team menu); the tables give the median. "Laptop" has no throttling. "Phone" is the DevTools 4x CPU slowdown with 50 Mbit/s and 10 ms. «Open» of `/` is the time from the navigation until the text «Выберите язык» shows. «Open» of the map is the time until the first map card is drawn. Sizes are the bytes of the files from the build; gzip is level 6.

| Measure                                                              | Before                       | After                                  |
| -------------------------------------------------------------------- | ---------------------------- | -------------------------------------- |
| Main file `index-*.js`, raw                                          | 2,428,197 B                  | 126,648 B (plus `core-*.js` 290,861 B) |
| Main file, gzip                                                      | 753,739 B                    | 42,010 B (plus `core` 89,917 B)        |
| JS the home page loads, gzip                                         | 753,739 B                    | 131,927 B                              |
| Transferred to open `/`, cold                                        | 797 KB                       | 176 KB (laptop), 209 KB (phone)        |
| Map chunk `TeamMap-*.js`, raw / gzip                                 | 2,757,618 / 764,643 B        | 2,757,948 / 764,706 B                  |
| `Cache-Control` of a hashed file                                     | `max-age=0, must-revalidate` | `max-age=31536000, immutable`          |
| `Cache-Control` of the page                                          | `max-age=0, must-revalidate` | `max-age=0, must-revalidate`           |
| `Content-Encoding` of both                                           | `gzip`                       | `gzip`                                 |
| Open `/`, cold, laptop                                               | 753 ms                       | 542 ms                                 |
| Open `/`, warm, laptop                                               | 715 ms                       | 272 ms                                 |
| Open `/`, cold, phone                                                | 2,614 ms                     | 1,016 ms                               |
| Open `/`, warm, phone                                                | 2,550 ms                     | 1,192 ms                               |
| Open `/team/map`, cold, laptop                                       | 1,605 ms                     | 1,636 ms                               |
| Open `/team/map`, warm, laptop                                       | 1,544 ms                     | 1,119 ms                               |
| Open `/team/map`, cold, phone                                        | 6,481 ms                     | 4,876 ms                               |
| Open `/team/map`, warm, phone                                        | 6,083 ms                     | 4,623 ms                               |
| Open the map from the Team menu, pointer on the link, laptop / phone | 949 / 3,603 ms               | 493 / 2,538 ms                         |

On a warm cache, opening `/` asks for 7 answers before (every build file is asked again, about 2 KB in all) and 3 after (the page and two data calls); no build file is asked.

Profile of `/team/map`, phone (4x CPU slowdown), median of seven runs:

| Measure                                             | Before     | After      |
| --------------------------------------------------- | ---------- | ---------- |
| Long tasks while the map opens                      | 10         | 8          |
| Blocking time while the map opens (sum over 50 ms)  | 5,718 ms   | 4,487 ms   |
| Frames per second while panning and zooming (4.7 s) | 51.2       | 51.4       |
| 95th percentile frame time while panning            | 33.3 ms    | 16.8 ms    |
| Longest frame while panning                         | 117 ms     | 133 ms     |
| Long tasks while panning                            | 9 (780 ms) | 9 (822 ms) |

With the pointer resting a further 1 s on the link before the click, the open from the Team menu takes 911 → 490 ms on a laptop and 3,703 → 2,981 ms on a phone. That run is noisy: one of the five runs after took 5.5 s.

## Does it meet "without visible lag"?

The assumptions of the task were: map drawn within about 3 s, about 30 frames per second at 4x slowdown, main chunk clearly smaller than 2.4 MB.

- **Main chunk:** met. The first load is 127 kB plus the 291 kB `core` chunk, from 2.43 MB.
- **Frames while panning:** met, 51 per second at 4x, but it did not change, because the work was already smooth. Headless Chromium draws with software, so a phone with a GPU may differ.
- **Map drawn within 3 s:** met on a laptop (1.1–1.6 s) and, at 4x slowdown, only when the map opens from the Team menu (2.5–3.0 s). Not met when the map is the first page of a visit at 4x slowdown (4.6–4.9 s). The runtime of the map is the limit, and nothing here can make it smaller without taking away what the map shows. A person must decide whether a smaller map (fewer views, or no search and details) is worth it.

## Consequences

- A first visit to `/` transfers about a quarter of the bytes it did (797 → 176 KB). A repeat visit asks for no build file.
- A release fetches the small app chunk and keeps `core`. The page chunks still change their names on each release, because they import the app chunk by its hashed name.
- **Known gap:** a missing file under `/assets/` (for example a chunk of an old release that is gone) is answered by the single-page-application fallback of `wrangler.prod.toml` with the page as `200 OK` and the one-year `immutable` header. The browser then keeps that wrong answer for that address. The address never gets a real file, so a visitor sees only the failed load they would see anyway, but the answer should be `404`. The fix is a change to the Worker or the server settings, so it is not part of this work.
- Not measured: Caddy and HTTPS (no Docker in the workspace; the proxy adds no cache or compression headers), a real phone, a real GPU, and the real gzip level of workerd (level 6 assumed).
- A change to the front end that moves one of these numbers should update this record.
