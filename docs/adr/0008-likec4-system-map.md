# The system map is code in `architecture/`, drawn with LikeC4

The team keeps one map of the system: products, scopes, clients, external modules and the processes between them. The map is text in `architecture/*.c4`, written in [LikeC4](https://likec4.dev), and lives in git with the code. `pnpm run architecture:validate` runs in `mise run check`, so a map that does not parse, or that points at a missing element, fails the check. The version of `likec4` is pinned in the root `package.json`.

**Context:** the only scheme of the system was a hand-drawn one. It showed no scopes or clients, nobody updated it with the code, and a reader could not tell whether it was still true. New team members did not find the processes (Обработка Материала and the others) in one place. We want a map that a change to the code can change in the same pull request, that has views for different readers (business, engineering, one process), and that the web app can show later.

**Decision:** LikeC4. It is architecture as code: a model of elements and relations, and views over it. It has dynamic views for processes, and a React component, so the later map page in the web app can render the same files without a second source. It runs from the root as one tool and needs no server.

**Folder:** `architecture/` at the repository root, with one file per kind of element (`products.c4`, `clients.c4`, `external.c4`, `relations.c4`, `specification.c4`, `views.c4`). It is not a workspace package, because the folder has no code of its own. It is not inside `docs/`, because the documents there pass the Markdown lint and the link check, and the map is not Markdown. Elements link to code and documents by relative path.

**Tags for processes:** the registry in `libs/flows/src/registry.ts` has one machine for each process. For each machine id the model declares the tag `flow-<machine id>` (`flow-materialProcessing`, `flow-sourceExtraction`, `flow-materialDigest`, `flow-textbookEdit`) in `architecture/specification.c4`. A view of a process carries the tag of its machine. A new machine in the registry needs a new tag and a tagged view, so the map follows the code.

**Considered options:**

- **Backstage:** a developer portal with its own server, database and plugins. Too much to run and keep up for a team of this size, and it describes services, not our views and processes.
- **Structurizr:** also architecture as code, but its viewer is a separate Java server, and there is no component to show the views inside our web app.
- **EventCatalog:** made to document events, queues and message schemas. Our system is described by products, scopes and processes, which it does not model.
- **Own catalog:** we would write and maintain the parser, the layout and the viewer ourselves, which is more work than the map is worth.

**Consequences:**

- The map is reviewed in the pull request that changes the system. A stale map is a review finding, as stale code is.
- `mise run check` gets one more step and the repository gets one more dev dependency, `likec4`. Upgrading it is a normal dependency change.
- The map page in the web app and a test that every machine of the registry has a tagged view come later, as separate tasks.
- The map replaces the hand-drawn scheme of systems. The entity diagram in `docs/domain/model.md` stays: it shows the data, not the systems.
