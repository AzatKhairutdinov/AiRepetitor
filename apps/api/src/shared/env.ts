/** How a password is hashed and checked; the shape Better Auth takes. */
export interface PasswordHash {
  hash: (password: string) => Promise<string>;
  verify: (data: { hash: string; password: string }) => Promise<boolean>;
}

/** What a run of Processing gets: the Material, and whether it goes on from the saved result. */
export interface ProcessingParams {
  materialId: string;
  /** Set when an earlier run died: the new run goes on from the Material's saved flow. */
  resume?: true;
}

export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  /** The built web app. Bound only in wrangler.prod.toml; dev has no web build to serve. */
  ASSETS?: Fetcher;
  /** Processing of one Material (Cloudflare Workflow, class MaterialProcessing). */
  PROCESSING: Workflow<ProcessingParams>;
  /** Jobs on data stored before an update (Cloudflare Workflow, class OneTimeJobs). */
  ONE_TIME_JOBS: Workflow;
  /** Key of the OpenAI-compatible model provider. */
  DEEPINFRA_API_KEY?: string;
  /** Key of OpenAI, for the model of the lesson. */
  OPENAI_API_KEY?: string;
  /** Model of the lesson: OpenAI base URL and model id. */
  LESSON_BASE_URL?: string;
  LESSON_MODEL?: string;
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
   * When the app started, in seconds since 1970. Only production sets it
   * (deploy/app-entrypoint.sh): restart recovery replaces at once a run that did nothing since.
   */
  APP_STARTED_AT?: string;
  /**
   * A password hash that tests hand in with the Env. Functions cannot come from a Workers binding or
   * a variable, so a deployment cannot set it. Without it, the real slow hash runs.
   */
  TEST_PASSWORD_HASH?: PasswordHash;
  /**
   * An S3-compatible file server (Garage, R2, AWS S3). When the endpoint and both keys are set,
   * links and file reads, checks and deletes go to it; otherwise to the R2 binding and the local
   * storage route.
   */
  S3_ENDPOINT?: string;
  /** Where the browser reaches the server; defaults to S3_ENDPOINT, which the API and the worker use. */
  S3_PUBLIC_ENDPOINT?: string;
  /** Signing region; defaults to "auto", which R2 takes. */
  S3_REGION?: string;
  /** Bucket; defaults to the bucket bound as FILES in wrangler.toml. */
  S3_BUCKET?: string;
  S3_ACCESS_KEY_ID?: string;
  S3_SECRET_ACCESS_KEY?: string;
  /** The older names of the S3 settings for R2. Each one fills the S3 setting that is not set. */
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET?: string;
}
