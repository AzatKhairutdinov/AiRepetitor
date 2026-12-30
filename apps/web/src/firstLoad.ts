import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The folder of the source, which `@/` stands for. */
export const src = dirname(fileURLToPath(import.meta.url));

// A static import or re-export, as written: `import X from "a"`, `import { X } from "a"`,
// `import * as X from "a"`, `import "a"`, `export { X } from "a"`. A type import and a
// dynamic `import("a")` are not in the pattern: they bring no code into the first load.
const STATIC_IMPORT =
  /^(?:import|export)\s+(?!type\b)(?:[\w$]+\s*,?\s*)?(?:\{[^}]*\}|\*\s+as\s+[\w$]+)?\s*from\s+"([^"]+)"|^import\s+"([^"]+)"/gm;

/** The first load: every file and package that an entry file reaches through static imports. */
export function firstLoad(entry: string): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [entry];
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (files.has(file)) continue;
    files.add(file);
    for (const m of readFileSync(file, "utf8").matchAll(STATIC_IMPORT)) {
      const from = m[1] ?? m[2];
      const local = from.startsWith("@/")
        ? resolve(src, from.slice(2))
        : from.startsWith(".")
          ? resolve(dirname(file), from)
          : null;
      if (local === null) packages.add(from);
      else if (existsSync(local) && /\.tsx?$/.test(local)) queue.push(local);
    }
  }
  return { files, packages };
}
