// Layer control for apps/api/src and apps/web/src (docs/adr/0011-scopes-and-layer-control.md).
// Run: pnpm exec depcruise --config .dependency-cruiser.cjs apps/api/src apps/web/src
// A scope is a folder `scopes/<scope>` named after a scope of architecture/*.c4; its one public door is `index.ts`.
const SCOPES = "^apps/(?:api|web)/src/scopes/";
const COMMON = "^apps/(?:api/src/(?:shared|db)|web/src/(?:shared|components|lib|styles|app))/";

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "scope-internals",
      comment:
        "Code outside a scope imports only its index.ts. This covers handlers/, index.ts and tests. worker.ts has its own rule: worker-entry.",
      severity: "error",
      from: { pathNot: [SCOPES, "^apps/api/src/worker\\.ts$"] },
      to: { path: `${SCOPES}[^/]+/`, pathNot: `${SCOPES}[^/]+/index\\.ts$` },
    },
    {
      name: "scope-internals-between-scopes",
      comment: "A scope imports only the index.ts of another scope.",
      severity: "error",
      from: { path: "^(apps/(?:api|web)/src/scopes/[^/]+)/" },
      to: {
        path: `${SCOPES}[^/]+/`,
        pathNot: ["^$1/", `${SCOPES}[^/]+/index\\.ts$`],
      },
    },
    {
      name: "worker-entry",
      comment:
        "The one exception: worker.ts exports the Workflow class named in wrangler.toml, so it may import scopes/orchestration/workflow.ts. It imports no other scope file.",
      severity: "error",
      from: { path: "^apps/api/src/worker\\.ts$" },
      to: {
        path: `${SCOPES}[^/]+/`,
        pathNot: [
          `${SCOPES}[^/]+/index\\.ts$`,
          "^apps/api/src/scopes/orchestration/workflow\\.ts$",
        ],
      },
    },
    {
      name: "common-not-scopes",
      comment:
        "Common code (shared/, db/, and in the web app components/, lib/, styles/, app/) imports nothing from a scope.",
      severity: "error",
      from: { path: COMMON },
      to: { path: SCOPES },
    },
    {
      name: "web-not-api",
      comment:
        "The web app imports nothing from the API app. Shared types come from libs/contract.",
      severity: "error",
      from: { path: "^apps/web/" },
      to: { path: "^apps/api/" },
    },
    {
      name: "no-circular",
      comment: "Files do not import each other in a circle, also not through an index.ts.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    // Type-only imports count: a cycle of types is a cycle.
    tsPreCompilationDeps: true,
    // The "@/…" imports of the web app.
    webpackConfig: { fileName: ".dependency-cruiser.resolve.cjs" },
    includeOnly: "^apps/(?:api|web)/",
    doNotFollow: { path: "node_modules" },
    reporterOptions: {
      archi: {
        // One box for each scope folder; everything else collapses to its top folder.
        collapsePattern: "^apps/(?:api|web)/src/scopes/[^/]+",
      },
    },
  },
};
