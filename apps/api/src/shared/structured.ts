// Structured answers of the models (strict JSON Schema mode) for a contract shape: the schema to
// send, reading the answer, and walking its text fields for the plain-Russian Code Checks. The
// shapes come from TypeSpec via the generated zod schemas; nothing here restates them.
import { z } from "zod";
import type { CodeChecks } from "../../../../libs/contract/src/server/api.schemas.ts";

/** TypeSpec `TargetText` reaches the generated zod schema only as this description prefix. */
const TARGET_TEXT = "TargetText:";

type Json = Record<string, unknown>;

/**
 * Strict-mode JSON Schema (`response_format: json_schema, strict: true`): every property
 * required, an optional one may be null instead, no extra properties.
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

type Read<T> = { ok: true; value: T } | { ok: false; errors: string[] };

/** One text field; `target` when it is in the target language. */
export interface TextField {
  text: string;
  target: boolean;
}

/** A contract shape the models answer in. */
export interface Structured<T> {
  /** The `json_schema` part of `response_format`. */
  responseFormat(): { name: string; strict: true; schema: unknown };
  /** The model's answer as T, or what is wrong with it, for the model's next try. */
  read(text: string): Read<T>;
  /** Every text field of a value, in reading order. */
  texts(value: T): TextField[];
}

export function structured<T>(name: string, schema: z.ZodType<T>): Structured<T> {
  let jsonSchema: unknown = null;
  let markerChecked = false;
  return {
    responseFormat() {
      jsonSchema ??= strict(z.toJSONSchema(schema));
      return { name, strict: true, schema: jsonSchema };
    },
    read(text) {
      let value: unknown;
      try {
        value = extractJson(text);
      } catch {
        return { ok: false, errors: ["Ответ не JSON или JSON обрезан. Пришлите JSON целиком."] };
      }
      const parsed = schema.safeParse(dropNulls(value));
      if (parsed.success) return { ok: true, value: parsed.data };
      return {
        ok: false,
        errors: parsed.error.issues
          .slice(0, 20)
          .map((i) => `Поле ${i.path.join(".") || "(корень)"}: ${i.message}`),
      };
    },
    texts(value) {
      // Without the marker every field would count as Russian and plain-Russian checks would
      // flag the target language; fail loudly instead of checking the wrong text.
      if (!markerChecked) {
        if (!JSON.stringify(z.toJSONSchema(schema)).includes(TARGET_TEXT))
          throw new Error(
            `The ${name} schema lost its "${TARGET_TEXT}" marker; see specs/main.tsp`,
          );
        markerChecked = true;
      }
      const out: TextField[] = [];
      collect(schema, value, false, out);
      return out;
    },
  };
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

export const words = (text: string) => text.match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu) ?? [];
export const sentences = (text: string) =>
  text.split(/(?<=[.!?…])\s+/).filter((s) => s.trim() !== "");

/** Plain Russian, in Russian fields only: sentence length, forbidden words and stop words. */
export function plainRussianViolations(texts: TextField[], checks: CodeChecks): string[] {
  const violations: string[] = [];
  const forbidden = checks.forbiddenWords.map((w) => w.toLowerCase());
  // An Edition saved before stop words existed has no list.
  const stop = (checks.stopWords ?? []).map((w) => w.toLowerCase());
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
    for (const word of stop)
      if (lower.includes(` ${word} `))
        violations.push(`Стоп-слово «${word}» в тексте: «${text.trim().slice(0, 120)}».`);
  }
  return violations;
}
