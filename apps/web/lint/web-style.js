/*
 * The oxlint plugin of the web style rules (ADR 0010). Oxlint's own rules cover inline style and raw
 * elements (see .oxlintrc.json); this plugin covers the rest:
 *
 * - `web-style/known-classes`: every class in a class list is a Tailwind class of our theme, and
 *   none sets an arbitrary value (`p-[7px]`, `[color:red]`).
 * - `web-style/no-colour-code`: no colour code (`#fff`, `rgb(...)`) outside the token file.
 * - `web-style/no-inline-style`: no `style` prop on an element or a part.
 * - `web-style/no-raw-elements`: no raw `<button>`, `<input>`, `<select>`, `<textarea>`, `<table>` or `<dialog>`.
 *
 * The check of a class asks Tailwind itself, with `tokens.css` as the theme, so a class that
 * Tailwind would drop (a palette name, a typo) fails here.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { __unstable__loadDesignSystem as loadDesignSystem } from "tailwindcss";

const here = dirname(fileURLToPath(import.meta.url));
const tokens = new URL("../src/styles/tokens.css", import.meta.url);
const resolve = createRequire(import.meta.url).resolve;

const design = await loadDesignSystem(readFileSync(tokens, "utf8"), {
  base: dirname(fileURLToPath(tokens)),
  // The diagram library's own sheet holds no Tailwind class, so it loads empty.
  loadStylesheet: async (id, base) => {
    if (!id.endsWith(".css") || id.startsWith("@xyflow/")) return { path: id, base, content: "" };
    const path = resolve(id, { paths: [base, here] });
    return { path, base: dirname(path), content: readFileSync(path, "utf8") };
  },
});

/** Calls whose arguments are class lists. */
const CLASS_FUNCTIONS = new Set(["cn", "clsx", "cx", "twMerge"]);
/** Properties whose value is a class list. */
const CLASS_PROPERTIES = new Set(["className", "class"]);
/** A variable that holds a table of class lists is named like this. */
const CLASS_TABLE = /class(es)?$/i;
/** Marker classes that Tailwind variants (`group-hover:`, `peer-checked:`) look for. They style nothing. */
const MARKER = /^(group|peer)(\/[\w-]+)?$/;

const COLOUR_CODE =
  /(?:^|[^\w&])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;

/** @type {Map<string, "ok" | "unknown" | "arbitrary">} */
const verdicts = new Map();

/** What Tailwind makes of one class. */
function verdict(name) {
  let result = verdicts.get(name);
  if (result) return result;
  if (MARKER.test(name)) result = "ok";
  else if (design.candidatesToCss([name])[0] === null) result = "unknown";
  else {
    const arbitrary = design
      .parseCandidate(name)
      .some(
        (c) => c.kind === "arbitrary" || (c.kind === "functional" && c.value?.kind === "arbitrary"),
      );
    result = arbitrary ? "arbitrary" : "ok";
  }
  verdicts.set(name, result);
  return result;
}

/**
 * The string literals of a class list expression, with the node to report on. `keys` reads the
 * keys of an object (`cn({ "p-4": on })`); otherwise it reads the values (a table of classes).
 * Calls are left to the call visitor, so a class is not reported twice.
 */
function* strings(node, keys = false) {
  if (!node) return;
  switch (node.type) {
    case "Literal":
      if (typeof node.value === "string") yield { node, text: node.value };
      break;
    case "TemplateLiteral": {
      // A class cut by an expression (`p-${n}`) is not whole: read only what is on its own.
      const last = node.quasis.length - 1;
      for (const [i, quasi] of node.quasis.entries()) {
        const parts = (quasi.value.cooked ?? "").split(/\s+/);
        const from = i > 0 && !/^\s/.test(quasi.value.cooked ?? "") ? 1 : 0;
        const to =
          i < last && !/\s$/.test(quasi.value.cooked ?? "") ? parts.length - 1 : parts.length;
        yield { node: quasi, text: parts.slice(from, to).join(" ") };
      }
      break;
    }
    case "JSXExpressionContainer":
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "ParenthesizedExpression":
      yield* strings(node.expression, keys);
      break;
    case "ConditionalExpression":
      yield* strings(node.consequent, keys);
      yield* strings(node.alternate, keys);
      break;
    case "LogicalExpression":
      if (node.operator !== "&&") yield* strings(node.left, keys);
      yield* strings(node.right, keys);
      break;
    case "ArrayExpression":
      for (const element of node.elements) yield* strings(element, keys);
      break;
    case "ObjectExpression":
      for (const property of node.properties) {
        if (property.type !== "Property") continue;
        yield* keys ? strings(property.key, keys) : strings(property.value, keys);
      }
      break;
  }
}

const knownClasses = {
  meta: {
    type: "problem",
    docs: { description: "Allow only Tailwind classes of our theme, with no arbitrary value" },
    schema: [
      {
        type: "object",
        properties: {
          // Class lists kept in a variable whose name does not end in `Class` or `Classes`.
          tables: { type: "array", items: { type: "string" } },
          // File ending -> arbitrary-value classes that file has today. The list only shrinks.
          allowArbitrary: {
            type: "object",
            additionalProperties: { type: "array", items: { type: "string" } },
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = context.options[0] ?? {};
    const tables = new Set(options.tables ?? []);
    const file = context.filename.replaceAll("\\", "/");
    const allowed = new Set(
      Object.entries(options.allowArbitrary ?? {}).flatMap(([ending, names]) =>
        file.endsWith(ending) ? names : [],
      ),
    );
    const reported = new Set();

    function check(found) {
      for (const { node, text } of found) {
        for (const name of text.split(/\s+/)) {
          if (!name) continue;
          const key = `${node.range[0]} ${name}`;
          if (reported.has(key)) continue;
          const result = verdict(name);
          if (result === "unknown") {
            reported.add(key);
            context.report({
              node,
              message: `"${name}" is not a class of the theme. Use a name from tokens.css and Tailwind, or a part from the catalog.`,
            });
          } else if (result === "arbitrary" && !allowed.has(name)) {
            reported.add(key);
            context.report({
              node,
              message: `"${name}" sets an arbitrary value. Use a class of the theme, or add a token or a variant to a part.`,
            });
          }
        }
      }
    }

    return {
      JSXAttribute(node) {
        if (node.name.type === "JSXIdentifier" && CLASS_PROPERTIES.has(node.name.name)) {
          check(strings(node.value));
        }
      },
      CallExpression(node) {
        if (node.callee.type !== "Identifier" || !CLASS_FUNCTIONS.has(node.callee.name)) return;
        for (const argument of node.arguments) {
          check(argument.type === "ObjectExpression" ? strings(argument, true) : strings(argument));
        }
      },
      Property(node) {
        const name = node.key.type === "Identifier" ? node.key.name : node.key.value;
        if (CLASS_PROPERTIES.has(name)) check(strings(node.value));
      },
      VariableDeclarator(node) {
        if (
          node.id.type === "Identifier" &&
          (CLASS_TABLE.test(node.id.name) || tables.has(node.id.name))
        ) {
          check(strings(node.init));
        }
      },
    };
  },
};

const noColourCode = {
  meta: {
    type: "problem",
    docs: { description: "Forbid colour codes: colours come from tokens.css" },
    schema: [],
  },
  create(context) {
    const report = (node, text) => {
      if (COLOUR_CODE.test(text)) {
        context.report({
          node,
          message: "A colour code is not allowed here. Add a token in tokens.css and use its name.",
        });
      }
    };
    return {
      Literal(node) {
        if (typeof node.value === "string") report(node, node.value);
      },
      TemplateElement(node) {
        report(node, node.value.cooked ?? "");
      },
    };
  },
};

/** The raw elements that a part of components/ui stands for. */
const RAW_ELEMENTS = {
  button: "Button",
  input: "Input or Field",
  select: "Select",
  textarea: "Textarea",
  table: "Table, or DataTable from components/kit",
  dialog: "Dialog",
};

const noRawElements = {
  meta: {
    type: "problem",
    docs: { description: "Forbid raw button, input, select, textarea, table and dialog elements" },
    schema: [],
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        const name = node.name.type === "JSXIdentifier" ? node.name.name : "";
        if (Object.hasOwn(RAW_ELEMENTS, name)) {
          context.report({
            node,
            message: `<${name}> is a raw element. Use ${RAW_ELEMENTS[name]} from components/ui.`,
          });
        }
      },
    };
  },
};

const noInlineStyle = {
  meta: {
    type: "problem",
    docs: { description: "Forbid the style prop: looks come from classes of the theme" },
    schema: [],
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type === "JSXIdentifier" && node.name.name === "style") {
          context.report({
            node,
            message: "Inline style is not allowed here. Use a class of the theme.",
          });
        }
      },
    };
  },
};

export default {
  meta: { name: "web-style" },
  rules: {
    "known-classes": knownClasses,
    "no-colour-code": noColourCode,
    "no-inline-style": noInlineStyle,
    "no-raw-elements": noRawElements,
  },
};
