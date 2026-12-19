---
paths: ["libs/flows/**", "apps/api/src/scopes/orchestration/**"]
---

# Flows: the machine decides, the Workflow executes

Processing is XState v5 machines in `libs/flows` run by one generic loop in `apps/api/src/scopes/orchestration/run.ts` inside a Cloudflare Workflow (ADR 0004). D1 is the source of truth for state; the Workflow only gives durability.

## Machine (`libs/flows`)

- Every business branch is a guard or an action of a machine. The executor maps an action name to I/O and returns the machine's next event; it holds no `if` about the domain.
- Machines are pure: no I/O, no `Date.now()`, no randomness. Data a guard needs arrives in the event or the context.
- Every state carries `meta: { owner, title }` (`meta.ts`). A new machine goes into `FLOWS` in `registry.ts`, and the Team diagrams pick it up.
- A changed machine shape (states, context, events) bumps its `*_VERSION`. Stored snapshots of the old version are refused, never guessed. The one exception is restart recovery: it does not read an old snapshot but builds a new one from facts of D1 and storage (`rebuildProcessing`, ADR 0004).
- Snapshots are created and restored only through `runtime.ts`.

## Executor (`run.ts`)

- I/O runs only inside `step.do`. `advanceFlow()` is pure, so it runs outside steps.
- Step names are deterministic: prefix + loop counter + action. A shipped flow keeps its step names and order; a Workflow replays by name.
- Every step is idempotent: it may run again after a retry or an eviction. Write with upserts or ids derived from the step name.
- Every wake from `step.waitForEvent` is confirmed against D1 inside a step before the machine advances. Events repeat and are buffered (see `confirmSourceDone`, `holdsProfile`).
- Each transition is saved to D1 (snapshot + transition log with owner) in its own step.
- Steps stay under the Free plan's 10 ms CPU: heavy work goes to the worker or a model call.

## Failures

Follow `fallbacks.md`: every failure state names its cause for the Learner and leads to a next action.

## Proof

- `libs/flows/src/flows.test.ts`: every state has meta, is reachable and can reach a final state.
- `apps/api` tests drive `runProcessing` with an in-memory step executor. It runs each step once, so durability (replay, retries) is checked live under `wrangler dev`.
