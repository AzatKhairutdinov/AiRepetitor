# A quick check for agents; the full check stays the gate

The full check (`mise run check`) runs every linter, build and test, also for parts the change never touched. An agent that edits one document waits for the Rust build and the screenshot tests. So agents ran the check rarely, or late.

Now there are two checks, and two more commands for links:

- **`mise run check:affected [base]` is the quick check.** It runs the cheap linters on the whole repository, then `nx affected -t check` for the projects the change touched. The base is the argument, or else the commit where the branch left `origin/main`.
- **`mise run check` is the full check.** CI and the merge run it. Nothing about it changed, except that its link test is offline.
- **`mise run check:links-external` is manual.** It tests links to outside sites and needs the network. It is not part of `check` and not scheduled.

Agents run the quick check before they finish. The rules say so (`CLAUDE.md`, `.claude/rules/git-workflow.md`, `.claude/rules/quality-gates.md`), and so does the README.

**The cache.** Each project has a `check` target in its `project.json`. Nx stores the result of a target, keyed by the project's files, the files of the projects it depends on, and the files of the `toolchain` input in `nx.json` (`mise.toml`, the lockfile, `package.json` and the TypeScript settings). When none of these changed, Nx replays the stored result and starts nothing. Nx does not store a failed run, so a failure cannot be replayed as a pass; the next run starts the checks again. The `contract` project also reads `specs/`, `content/`, `GLOSSARY.md` and the generator scripts, because its check finds stale generated code. The `tooling` project depends on every other project, so it runs for any change to one of them.

**The offline link test.** The full check tests links between files and links to headings with `lychee --offline --include-fragments`. Links to outside sites are skipped there, because a site that is down must not turn the gate red or make it slow. `check:links-external` tests them on request.

**Why the full check stays the gate:** the quick check trusts the project graph of Nx. A file that belongs to no project, or a dependency that Nx does not see, starts nothing heavy. The full check starts everything, so a gap in the graph shows there and cannot reach `main`.

**Considered options:** making `check` itself affected-only (the gate would then rely on the graph); a schedule for the outside-link test (a dead outside site would open work that has nothing to do with a change).

## Proof of 2026-12-16

Which projects start their heavy checks for a changed file. Run in the workspace with `pnpm nx show projects --affected --withTarget=check --files=<file>`:

| Changed file                     | Projects that start                 |
| -------------------------------- | ----------------------------------- |
| `apps/worker/Cargo.toml`         | `worker`                            |
| `apps/web/src/main.tsx`          | `web`, `tooling`                    |
| `apps/api/src/index.ts`          | `api`, `tooling`                    |
| `specs/main.tsp`                 | `contract`                          |
| `GLOSSARY.md`                    | `contract`                          |
| `libs/contract/src/index.ts`     | `contract`, `api`, `web`, `tooling` |
| `libs/flows/src/index.ts`        | `api`, `web`, `tooling`             |
| `libs/formats/src/index.ts`      | `api`, `web`, `tooling`             |
| `architecture/products.c4`       | `architecture`, `web`, `tooling`    |
| `mise.toml`                      | all six projects                    |
| `.config/mise/conf.d/tasks.toml` | all six projects                    |
| `README.md`, `docs/**`           | none; the cheap linters cover them  |

Each project starts only its own checks and those of the projects that depend on it. A change to `specs/main.tsp` starts only `contract`: its check fails while the generated code is stale. After `mise run generate`, the files of `libs/contract` change, and `api`, `web` and `tooling` start too.

Link tests, run with `lychee` 0.24.2 and `lychee.toml` on scratch files outside the repository:

| Scratch file                                | `--offline --include-fragments`        | Network, as `check:links-external`  |
| ------------------------------------------- | -------------------------------------- | ----------------------------------- |
| a link to a heading that does not exist     | fails: "Cannot find fragment" (exit 2) | not run                             |
| a link to a missing heading of another file | fails: "Cannot find fragment" (exit 2) | not run                             |
| a link to a dead outside site               | skipped, exit 0                        | fails: "Connection failed" (exit 2) |

So a broken heading link fails the full check, and a dead outside link fails only the manual check.

**What the proof did not cover:** the agent that wrote this record could start checks only through the worker's `check` command, which is the full check. It did not run `mise run check:affected` by hand with a planted violation. The table above shows which projects Nx selects; it does not show a heavy check failing. The reviewer can repeat that run: plant a violation in one file of a project, run `mise run check:affected`, and confirm that the right project reports it and that the other projects do not start.
