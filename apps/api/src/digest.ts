// The Digest of a Material («Карта материала»): its JSON Schema for the model, reading the
// model's answer, the Code Checks (content/checks.yaml) and the plain text the Methodologist
// reads. The shape comes from the TypeSpec model `Digest`; nothing here restates it.
import { z } from "zod";
import type { CodeChecks, Digest } from "../../../libs/contract/src/server/api.schemas.ts";
import { MaterialsGetDigestResponse as DigestSchema } from "../../../libs/contract/src/server/api.zod.ts";

/** TypeSpec `TargetText` reaches the generated zod schema only as this description prefix. */
const TARGET_TEXT = "TargetText:";

type Json = Record<string, unknown>;

/**
 * Strict-mode JSON Schema of the Digest (`response_format: json_schema, strict: true`): every
 * property required, an optional one may be null instead, no extra properties.
 */
function strict(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strict);
  if (!node || typeof node !== "object") return node;
  const out: Json = {};
  for (const [key, value] of Object.entries(node as Json))
    if (key !== "$schema") out[key] = strict(value);
  if (out.type === "object" && out.properties && typeof out.properties === "object") {
    const properties = out.properties as Json;
    const required = new Set((out.required as string[] | undefined) ?? []);
    for (const key of Object.keys(properties))
      if (!required.has(key)) properties[key] = { anyOf: [properties[key], { type: "null" }] };
    out.required = Object.keys(properties);
    out.additionalProperties = false;
  }
  return out;
}

let jsonSchema: unknown = null;

/** The `json_schema` part of `response_format` for the Tutor's Digest answers. */
export function digestResponseFormat() {
  jsonSchema ??= strict(z.toJSONSchema(DigestSchema));
  return { name: "digest", strict: true, schema: jsonSchema };
}

/** Strict mode writes null for a missing optional field; the schema wants it left out. */
function dropNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(dropNulls);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Json)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => [k, dropNulls(v)]),
  );
}

/** The JSON object in a model's answer: the whole text, a ```json fence, or the outermost braces. */
function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const candidates = [text.trim(), fenced?.[1]?.trim()];
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return JSON.parse(candidate);
    } catch {
      // Try the next one.
    }
  }
  throw new Error("в ответе нет JSON");
}

export type ReadDigest = { ok: true; digest: Digest } | { ok: false; errors: string[] };

/** The model's answer as a Digest, or what is wrong with it, for the Tutor's next try. */
export function readDigest(text: string): ReadDigest {
  let value: unknown;
  try {
    value = extractJson(text);
  } catch {
    return { ok: false, errors: ["Ответ не JSON или JSON обрезан. Пришлите JSON целиком."] };
  }
  const parsed = DigestSchema.safeParse(dropNulls(value));
  if (parsed.success) return { ok: true, digest: parsed.data };
  return {
    ok: false,
    errors: parsed.error.issues
      .slice(0, 20)
      .map((i) => `Поле ${i.path.join(".") || "(корень)"}: ${i.message}`),
  };
}

/** One text field of a Digest; `target` when it is in the target language. */
interface TextField {
  text: string;
  target: boolean;
}

/** Walks the value along the zod schema, so a new text field is never missed. */
function collect(schema: z.ZodType, value: unknown, target: boolean, out: TextField[]) {
  const here = target || (schema.description?.startsWith(TARGET_TEXT) ?? false);
  const def = (schema as unknown as { _zod: { def: Json } })._zod.def;
  switch (def.type) {
    case "string":
      if (typeof value === "string") out.push({ text: value, target: here });
      return;
    case "optional":
    case "nullable":
      if (value !== undefined && value !== null)
        collect(def.innerType as z.ZodType, value, here, out);
      return;
    case "array":
      if (Array.isArray(value))
        for (const item of value) collect(def.element as z.ZodType, item, here, out);
      return;
    case "object":
      if (value && typeof value === "object")
        for (const [key, field] of Object.entries(def.shape as Record<string, z.ZodType>))
          collect(field, (value as Json)[key], here, out);
      return;
    default:
  }
}

let markerChecked = false;

/** Every text field of the Digest, in reading order. */
function digestTexts(digest: Digest): TextField[] {
  // Without the marker every field would count as Russian and plain-Russian checks would flag
  // the target language; fail loudly instead of checking the wrong text.
  if (!markerChecked) {
    if (!JSON.stringify(z.toJSONSchema(DigestSchema)).includes(TARGET_TEXT))
      throw new Error(`The Digest schema lost its "${TARGET_TEXT}" marker; see specs/main.tsp`);
    markerChecked = true;
  }
  const out: TextField[] = [];
  collect(DigestSchema, digest, false, out);
  return out;
}

const words = (text: string) => text.match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu) ?? [];
const sentences = (text: string) => text.split(/(?<=[.!?…])\s+/).filter((s) => s.trim() !== "");

/** Code Check violations in Russian, for the Tutor to fix; empty when the Digest passes. */
export function runCodeChecks(digest: Digest, checks: CodeChecks): string[] {
  const violations: string[] = [];

  // (1) Every branch of the map leads to a block, every block is on the map.
  const blockIds = new Set(digest.blocks.map((b) => b.id));
  const mapped = new Set(digest.map.map((m) => m.blockId));
  for (const item of digest.map)
    if (!blockIds.has(item.blockId))
      violations.push(`Ветка карты «${item.title}» ведёт к блоку ${item.blockId}, которого нет.`);
  for (const block of digest.blocks)
    if (!mapped.has(block.id)) violations.push(`Блока «${block.title}» нет на карте материала.`);
  if (blockIds.size !== digest.blocks.length)
    violations.push("У блоков повторяется id: у каждого блока свой id.");

  const texts = digestTexts(digest);
  // (2) Length of the whole Digest.
  const total = texts.reduce((sum, t) => sum + words(t.text).length, 0);
  if (total > checks.maxWords)
    violations.push(
      `Конспект длиннее ${checks.maxWords} слов (${total}). Сократите: оставьте главное.`,
    );

  // (3) Plain Russian, in Russian fields only.
  const forbidden = checks.forbiddenWords.map((w) => w.toLowerCase());
  for (const { text } of texts.filter((t) => !t.target)) {
    for (const sentence of sentences(text)) {
      const count = words(sentence).length;
      if (count > checks.maxSentenceWords)
        violations.push(
          `Предложение длиннее ${checks.maxSentenceWords} слов (${count}): «${sentence.trim().slice(0, 120)}».`,
        );
    }
    const lower = ` ${words(text).join(" ").toLowerCase()} `;
    for (const word of forbidden)
      if (lower.includes(` ${word} `))
        violations.push(`Запретное слово «${word}» в тексте: «${text.trim().slice(0, 120)}».`);
  }
  return [...new Set(violations)];
}

/** The Digest as plain text with the Learner's section names; blocks are named by title. */
export function digestText(digest: Digest): string {
  const lines: string[] = ["# О чём материал", "", digest.about, "", "# Карта материала", ""];
  for (const item of digest.map) lines.push(`- ${item.title}`);
  for (const block of digest.blocks) {
    lines.push("", `## Блок «${block.title}»`, "", ...block.rules.flatMap((r) => [r, ""]));
    if (block.table) {
      lines.push(`Таблица: ${block.table.columns.join(" | ")}`);
      for (const row of block.table.rows)
        lines.push(
          row
            .map((cell) => cell.segments.map((s) => (s.changed ? `*${s.text}*` : s.text)).join(""))
            .join(" | "),
        );
      lines.push("");
    }
    for (const example of block.examples)
      lines.push(`- ${example.target} — ${example.translation}`);
  }
  lines.push("", "# Частые ошибки", "");
  for (const m of digest.mistakes)
    lines.push(`- ${m.wrong} → ${m.right}${m.note ? ` (${m.note})` : ""}`);
  lines.push("", "# Слова", "");
  for (const w of digest.words)
    lines.push(`- ${w.word} — ${w.translation}${w.note ? ` (${w.note})` : ""}`);
  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
