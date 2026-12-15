/** How a password is hashed and checked; the shape Better Auth takes. */
export interface PasswordHash {
  hash: (password: string) => Promise<string>;
  verify: (data: { hash: string; password: string }) => Promise<boolean>;
}

export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  /** The built web app. Bound only in wrangler.prod.toml; dev has no web build to serve. */
  ASSETS?: Fetcher;
  /** Processing of one Material (Cloudflare Workflow, class MaterialProcessing). */
  PROCESSING: Workflow<{ materialId: string }>;
  /** Key of the OpenAI-compatible model provider. */
  DEEPINFRA_API_KEY?: string;
  /** Tutor model: OpenAI-compatible base URL and model id. */
  TUTOR_BASE_URL?: string;
  TUTOR_MODEL?: string;
  /** Methodologist model: OpenAI-compatible base URL and model id. */
  METHODOLOGIST_BASE_URL?: string;
  METHODOLOGIST_MODEL?: string;
  /** Methodologist of Textbook edits: OpenAI-compatible base URL and model id. */
  TEXTBOOK_METHODOLOGIST_BASE_URL?: string;
  TEXTBOOK_METHODOLOGIST_MODEL?: string;
  /** Revision rounds after the Methodologist; default 1. */
  REVISION_ROUNDS?: string;
  /** Shared secret of the extraction worker. */
  WORKER_TOKEN: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  /** More browser origins allowed to sign in, comma-separated (e.g. the dev server on the LAN). */
  BETTER_AUTH_TRUSTED_ORIGINS?: string;
  /**
   * A password hash that tests hand in with the Env. Functions cannot come from a Workers binding or
   * a variable, so a deployment cannot set it. Without it, the real slow hash runs.
   */
  TEST_PASSWORD_HASH?: PasswordHash;
  /** R2 S3 API credentials. When all are set, links point at R2 directly; otherwise at the local storage route. */
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  /** Bucket for the S3 API links; defaults to the bucket bound as FILES in wrangler.toml. */
  R2_BUCKET?: string;
}
