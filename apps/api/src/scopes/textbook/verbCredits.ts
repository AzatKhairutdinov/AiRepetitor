// The credits and the licences of the sources of the verb forms (ADR 0046). The build command writes
// them beside the forms (`scripts/build-verbs.ts`); the page of the credits shows them.
import { verbLicenceKey } from "@airepetitor/formats/verbs";
import type { Env } from "../../shared/env.ts";
import { objectStoreFor } from "../../shared/storage.ts";

/** The text of the credits and licences of a language; null when no forms of it are loaded. */
export const getVerbCredits = (env: Env, language: string) =>
  objectStoreFor(env).readText(verbLicenceKey(language));
