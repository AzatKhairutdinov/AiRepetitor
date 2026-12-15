# Code is sorted into scopes, and the code check guards the layers

The code check fails when code reaches into the inside of a scope, when common code uses a scope, when the web app uses the API app, or when files import each other in a circle. The scope folders are named after the scopes of the system map, and a test keeps the two in step. This record gives the choice of tool, the rules, the folder names and the two exceptions.

**Context:** nothing stopped one part of the code from reaching into another, and the map in `architecture/` ([ADR 0008](0008-likec4-system-map.md)) and the code could drift apart without a signal. A person or an agent who adds code could not tell where it belongs. This task delivers the guard. The tasks after it move the code under the guard one scope at a time and keep `mise run check` green.

## Decision

**The tool is dependency-cruiser.** It reads the real imports of `apps/api/src` and `apps/web/src`, checks them against rules written in `.dependency-cruiser.cjs`, and runs in `mise run check:fast` as `pnpm exec depcruise`. The same tool draws the report of the scope graph.

**The parser is TypeScript 5, for dependency-cruiser only.** dependency-cruiser reads TypeScript with the `typescript` package and supports only versions below 7. The repository uses TypeScript 7, which has no API for this. We tried the swc option first: it cannot read `.tsx`, and the web screens are `.tsx`. So `packageExtensions` in `pnpm-workspace.yaml` gives dependency-cruiser its own `typescript@5.9.3`. No other tool sees it, and the build still uses TypeScript 7. Type-only imports count (`tsPreCompilationDeps`), so a cycle of types is a cycle. The `@/` imports of the web app are resolved by `.dependency-cruiser.resolve.cjs`: the tsconfig route of dependency-cruiser reads `paths` against the working directory, not against `apps/web`.

**The folders.** Logic lives in `scopes/<scope>` of each app: `apps/api/src/scopes/<scope>` and `apps/web/src/scopes/<scope>`. The folder name is a scope id of `architecture/products.c4`: `auth`, `profiles`, `intake`, `extraction`, `orchestration`, `digest`, `textbook`, `chat`, `lifecycle`, `observability`, `economy`, `playbook`, `teamAccess`. A scope that has no code, such as `workouts`, and the platform scopes (`contractApi`, `scaffolding`, `quality`, `harness`) have no folder. Code that no scope owns goes to `shared/`. The web shell goes to `app/`. The test `architecture/scopes.test.ts` fails when a folder under `scopes/` is not a scope of the map. It passes while no `scopes/` folder exists.

**One public door.** Each scope has one file that others may import: `index.ts`. It has named exports only.

## The rules

| Rule                             | What it forbids                                                                                                                                     |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scope-internals`                | A file outside every scope (handlers, `index.ts`, tests, common code) imports a file of a scope other than its `index.ts`.                          |
| `scope-internals-between-scopes` | A file of one scope imports a file of another scope other than its `index.ts`.                                                                      |
| `worker-entry`                   | `apps/api/src/worker.ts` imports a scope file other than an `index.ts` or `scopes/orchestration/workflow.ts`.                                       |
| `common-not-scopes`              | `shared/` and `db/` in the API, and `shared/`, `components/`, `lib/`, `styles/` and `app/` in the web app, import anything from a `scopes/` folder. |
| `web-not-api`                    | A file of `apps/web` imports a file of `apps/api`. Shared types come from `libs/contract`.                                                          |
| `no-circular`                    | Files import each other in a cycle, also through an `index.ts`.                                                                                     |

Every rule has severity `error`. No rule is off, and none has a list of known violations. A cycle or a forbidden import is fixed in the code. Two rules need two entries because dependency-cruiser compares a file with its own scope only when it can name the scope in the `from` part.

## The two exceptions

- **`handlers/` stays flat.** `libs/contract/src/server/api.ts` imports `apps/api/src/handlers/*`, and orval writes the stubs of new handlers there (`libs/contract/orval.config.ts`). A handler is outside every scope, so it imports a scope only through its `index.ts`. It stays thin: it reads the session, validates and calls one function.
- **`worker.ts` may import `scopes/orchestration/workflow.ts`.** `apps/api/wrangler.toml` names the class `MaterialProcessing`, and `worker.ts` must export it. The class is kept out of `index.ts` of the scope, so that the Node tests do not load `cloudflare:workers`. The rule `worker-entry` limits the exception to that one file and that one import.

`db/` and `playbook.generated.ts` stay where they are and count as common code, because `drizzle.config.ts`, `mise.toml` and the scripts name their paths.

## The report

`mise run architecture:graph` writes `.reports/archi.dot`, the `archi` report with one box for each scope folder (`reporterOptions.archi.collapsePattern`). `.reports/` is ignored by git, and the task is not part of `mise run check`. Draw the file with Graphviz (`dot -Tsvg .reports/archi.dot -o .reports/archi.svg`) and compare it with the engineering view of the map.

## Proof

Each rule was shown to fail, as `.claude/skills/prove-gate/SKILL.md` asks, on 2026-12-15. One run of `mise run check` had six real violations in the tree, and `pnpm exec depcruise` in the `check:fast` step reported each one with its rule:

- `scope-internals`: a file of `apps/api/src` imported `scopes/chat/internal.ts`.
- `scope-internals-between-scopes`: `scopes/lifecycle/index.ts` imported `scopes/chat/internal.ts`.
- `worker-entry`: `worker.ts` imported `scopes/chat/internal.ts`. In the same run `worker.ts` also imported `scopes/orchestration/workflow.ts`, and the check accepted that import.
- `common-not-scopes`: `shared/` imported `scopes/chat/index.ts`.
- `web-not-api`: a file of `apps/web/src` imported `apps/api/src/env.ts`.
- `no-circular`: two web files imported each other through the `@/` alias, which also shows that the alias resolves.

A second run had a folder `apps/web/src/scopes/notascope`. The test `architecture/scopes.test.ts` failed in the `vitest` step and named the folder. The violations were removed after the runs and are not in the history.

## Considered options

- **Tags in the build tool (Nx module boundaries):** they need a tag on every project, and the scopes are folders inside two projects, not projects. Out of scope.
- **`eslint-plugin-boundaries` or an oxlint rule:** the repository has no ESLint, and oxlint has no import-graph rule. Cycles through several files need a graph, not a file-by-file lint.
- **`madge` for cycles only:** finds cycles, but has no path rules, so a second tool would be needed for the doors.
- **A list of known violations in the config:** would let the check start green without fixing anything. The repository rules forbid loosening a check, so a cycle is fixed in the code. The first cruise found none: the cycle of `storedDigest` named in the plan was already gone (`bbb4e99`), and the web screens have none.

## Consequences

- `mise run check:fast` gets one more step and the repository gets one more dev dependency, `dependency-cruiser`, with its own older `typescript` for reading code. Upgrading either is a normal dependency change. When dependency-cruiser supports TypeScript 7, remove the `packageExtensions` entry.
- A new file has one place to go: the folder of its scope, or `shared/` when no scope owns it.
