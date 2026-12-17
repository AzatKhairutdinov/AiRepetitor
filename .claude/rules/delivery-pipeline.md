# The delivery pipeline's settings live in `pipeline/`

The delivery pipeline is a self-hosted Polymath. Its settings for this repository are kept as files here and applied by the operator; the files are the source of truth. After a change in Polymath, update the file in the same operator pull request, and after a change of the file, apply it.

## Files

- `pipeline/workspace.json`: the agents' workspace of the client `app`. It holds the size (`medium`, 2 CPUs and 8 GB per job), the image (`.devcontainer/workspace.Dockerfile`, ADR 0007), the environment (`REQUIRE_FFMPEG=1`) and the prepare script. The prepare script installs pnpm packages and warms the worker's Rust build, so jobs start compiled. It also holds the check the agent must pass before it hands in a task: the quick check `mise run check:affected` against `POLYMATH_BASE_SHA`, the point where the task left its request branch, which the hub passes to every check (ADR 0016).
- `pipeline/agent-hub.json`: the agent hub: `maxParallelRuns` (jobs at once: 3; it was 2 for a while after Docker ran low on memory, and went back to 3 on 2026-12-17 with about 4 GB free), the agent timeout (60 minutes), the build timeouts and the orchestrator limits.

## Apply

Through the Polymath REST API, logged in as its MCP service account, with the HTTP client of the install (`~/.polymath-selfhosted/repo/agent-hub/dist/setup/polymath-http.js`). Never print its password or token.

- Workspace: `PUT /scopes/{scopeId}/clients/workspace` with the body of `pipeline/workspace.json`.
- Agent hub: `PUT /admin/agent-hub/settings` with the body of `pipeline/agent-hub.json`. Read it first (`GET`), because the answer also lists the allowed ranges.
- Find `scopeId` with the MCP tool `list_scopes` (scope `AiRepetitor`).

## What a new install also needs

These steps of the first setup are not in files; repeat them on a new install.

- The repository source is GitHub: in `PUT /scopes/{scopeId}/settings` set `source: github` and `instanceUrl: https://api.github.com` with a token that may push branches and open pull requests. The setup wizard checks tokens only against GitLab, so set this through the API. The agent's own token goes in with `PATCH /ai-agents/{id}`; its `provider` stays `gitlab`, the only value the field accepts.
- The processes are on, with the Claude Code token stored in the scope's AI connection. The request and task graphs are written with `PUT /scopes/{scopeId}/processes/{request|task}`.
- The MCP server for Claude Code: `claude mcp add --transport http pipeline https://127.0.0.1:19173/mcp`, then authenticate in `/mcp`.

## Rules that follow from the settings

- The workspace image copies `mise.toml` (tool versions only; the tasks live in `.config/mise/conf.d/tasks.toml`, which it does not copy). A change of `mise.toml` or of the Dockerfile makes every job build a new base image and prepare again, about 20 minutes each. Bundle such changes into one operator pull request.
- A task cannot use a change of its own workspace image: the image is built from the job's start commit. Change the image in an earlier pull request.
- The agent may not run test runners outside its check, so it cannot make generated files such as screenshot references. The operator makes them in the workspace image (`mise run check:container`).
