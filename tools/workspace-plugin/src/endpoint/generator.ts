import { formatFiles, type Tree } from "@nx/devkit";
import { execSync } from "node:child_process";

interface Options {
  name: string;
  route: string;
  scope: string;
  method?: "get" | "post" | "put" | "delete";
}

const SCOPES = "apps/api/src/scopes";

export default async function (tree: Tree, options: Options) {
  const spec = "specs/main.tsp";
  const method = options.method ?? "get";
  const model = `${options.name[0]!.toUpperCase()}${options.name.slice(1)}Response`;
  const scopeDoor = `${SCOPES}/${options.scope}/index.ts`;
  const logicFile = `${SCOPES}/${options.scope}/${options.name}.ts`;
  const current = tree.read(spec, "utf-8") ?? "";
  if (current.includes(`op ${options.name}(`)) {
    throw new Error(`Operation ${options.name} already exists in ${spec}`);
  }
  // The scope is a folder of the system map; the generator never creates one.
  if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(options.scope) || !tree.exists(scopeDoor)) {
    throw new Error(
      `Scope "${options.scope}" has no folder with an index.ts at ${scopeDoor}. Pick a scope folder of ${SCOPES}.`,
    );
  }
  if (tree.exists(logicFile)) {
    throw new Error(`${logicFile} already exists`);
  }
  tree.write(
    spec,
    `${current.trimEnd()}

model ${model} {
  // TODO: describe the response
  ok: boolean;
}

@route("${options.route}")
@${method}
op ${options.name}(): ${model};
`,
  );
  // The handler stays thin and calls this function through the public door of the scope.
  tree.write(
    logicFile,
    `// TODO: describe what ${options.name} does for the Learner or the Team.
import type { ${model} } from "../../../../../libs/contract/src/server/api.schemas.ts";

export async function ${options.name}(): Promise<${model}> {
  throw new Error("${options.name} is not implemented");
}
`,
  );
  tree.write(
    scopeDoor,
    `${(tree.read(scopeDoor, "utf-8") ?? "").trimEnd()}\nexport { ${options.name} } from "./${options.name}.ts";\n`,
  );
  await formatFiles(tree);
  // Regenerate contract; Orval creates the handler stub in apps/api/src/handlers.
  return () => {
    execSync("pnpm nx run contract:generate", { stdio: "inherit" });
  };
}
