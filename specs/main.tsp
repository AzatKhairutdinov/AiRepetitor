import "@typespec/http";

using TypeSpec.Http;

@service(#{ title: "AiRepetitor API" })
namespace AiRepetitor;

model Health {
  status: "ok";
}

@route("/health")
@get
op health(): Health;

// --- Errors ------------------------------------------------------------------

@error
model NotFoundError {
  @statusCode _: 404;
  message: string;
}

@error
model ConflictError {
  @statusCode _: 409;
  message: string;
}

@error
model BadRequestError {
  @statusCode _: 400;
  message: string;
}

@error
model ForbiddenError {
  @statusCode _: 403;
  message: string;
}

@error
model UpgradeRequiredError {
  @statusCode _: 426;
  message: string;
}

@error
model UnauthorizedError {
  @statusCode _: 401;
  message: string;
}

// --- Profiles ----------------------------------------------------------------

/** ISO 639-1 code of a language a Learner can study. */
union LanguageCode {
  "en",
  "es",
  "fr",
  "de",
  "it",
  "pt",
  "zh",
  "ja",
  "ko",
  "tr",
  "sr",
}

model Language {
  code: LanguageCode;

  /** Russian name, also the name of a Profile for this language. */
  name: string;
}

model LanguageList {
  items: Language[];
}

/** One Learner studying one language. */
model Profile {
  id: string;
  language: LanguageCode;

  /** Named after the language, in Russian. */
  name: string;

  createdAt: utcDateTime;
}

model ProfileList {
  items: Profile[];
}

model CreateProfileRequest {
  language: LanguageCode;
}

@route("/languages")
@get
op listLanguages(): LanguageList;

@route("/profiles")
interface Profiles {
  @get
  listProfiles(): ProfileList | UnauthorizedError;

  @post
  createProfile(@body body: CreateProfileRequest): {
    @statusCode _: 201;
    @body body: Profile;
  } | UnauthorizedError | ConflictError;

  @route("/{profileId}")
  @get
  getProfile(@path profileId: string): Profile | UnauthorizedError | NotFoundError;
}

// --- Materials ---------------------------------------------------------------

union SourceKind {
  "pdf",
  "image",
  "document",
  "audio",
  "video",
}

/** uploading → uploaded → queued → extracting → extracted | failed */
union SourceStatus {
  "uploading",
  "uploaded",
  "queued",
  "extracting",
  "extracted",
  "failed",
}

/** uploading → uploaded → queued → processing → digestReady | failed */
union MaterialStatus {
  "uploading",
  "uploaded",
  "queued",
  "processing",
  "digestReady",
  "failed",
}

/** One file the Learner sent within a Material. */
model Source {
  id: string;
  fileName: string;
  kind: SourceKind;
  mimeType: string;
  size: int64;
  durationSeconds?: float64;
  status: SourceStatus;

  /** Russian reason for the Learner, set when status is failed. */
  errorReason?: string;
}

/** Everything the Learner sent the Tutor in one upload. */
model MaterialSummary {
  id: string;
  profileId: string;
  title?: string;
  status: MaterialStatus;
  createdAt: utcDateTime;
}

union TopicMark {
  "new",
  "extended",
}

/** A Topic this Material touched. */
model MaterialTopic {
  id: string;
  title: string;
  mark: TopicMark;
}

model Material {
  ...MaterialSummary;

  /** Russian reason for the Learner, set when status is failed. */
  errorReason?: string;

  sources: Source[];
  topics: MaterialTopic[];
}

model MaterialList {
  items: MaterialSummary[];
}

model NewSource {
  fileName: string;
  mimeType: string;
  size: int64;

  /** Seconds, when the browser could read it from the media metadata. */
  durationSeconds?: float64;
}

model CreateMaterialRequest {
  title?: string;
  sources: NewSource[];
}

/** A signed link to PUT one object. */
model WriteLink {
  url: string;

  /** Headers the PUT must carry. */
  headers: Record<string>;
}

/** Where the browser PUTs one file. */
model SourceUpload {
  sourceId: string;
  ...WriteLink;
}

model CreatedMaterial {
  material: Material;
  uploads: SourceUpload[];
}

@route("/profiles/{profileId}/materials")
interface ProfileMaterials {
  @get
  listMaterials(@path profileId: string): MaterialList | UnauthorizedError | NotFoundError;

  /** Registers a Material and its Sources and returns a write link per file. */
  @post
  createMaterial(@path profileId: string, @body body: CreateMaterialRequest): {
    @statusCode _: 201;
    @body body: CreatedMaterial;
  } | BadRequestError | UnauthorizedError | NotFoundError;
}

@route("/materials/{materialId}")
interface Materials {
  @get
  getMaterial(@path materialId: string): Material | UnauthorizedError | NotFoundError;

  /**
   * Deletes the Material with its Sources, files, Chat and links to Topics; Topics and Digest
   * versions stay. 409 while the Material waits for or goes through Processing.
   */
  @delete
  deleteMaterial(@path materialId: string):
    | NoContentResponse
    | ConflictError
    | UnauthorizedError
    | NotFoundError;

  /** Called after every PUT finished: checks the files are in storage. */
  @route("/uploaded")
  @post
  confirmUpload(@path materialId: string): Material | BadRequestError | UnauthorizedError | NotFoundError;

  /**
   * «Повторить» for a Material in «ошибка»: it goes back to the Profile queue and goes on from
   * the failed step. When no Source was read, the failed Sources are extracted again.
   * 409 when the Material is not in «ошибка».
   */
  @route("/retry")
  @post
  retryMaterial(@path materialId: string): Material | ConflictError | UnauthorizedError | NotFoundError;

  /** The Digest of the Material; 404 until Processing saved one. */
  @route("/digest")
  @get
  getDigest(@path materialId: string): Digest | UnauthorizedError | NotFoundError;

  /** The Chat of the Material, oldest Message first. */
  @route("/messages")
  @get
  listMessages(@path materialId: string): MessageList | UnauthorizedError | NotFoundError;
}

union MessageAuthor {
  "tutor",
  "learner",
}

/** One Message in the Chat of a Material; for now only the Tutor writes. */
model Message {
  id: string;
  author: MessageAuthor;
  text: string;
  createdAt: utcDateTime;
}

model MessageList {
  items: Message[];
}

/**
 * «Повторить» for a Source in «ошибка» while its Material is in «ошибка»: the Source is extracted
 * again and Processing goes on; Sources already read are not extracted again.
 * Returns the Material; 409 when the Source or its Material is not in «ошибка».
 */
@route("/sources/{sourceId}/retry")
@post
op retrySource(@path sourceId: string): Material | ConflictError | UnauthorizedError | NotFoundError;

// --- Digest of a Material («Карта материала») --------------------------------------
// The Tutor answers in exactly this shape (strict JSON Schema mode); the API validates it with the
// generated zod schema. Russian text is `string`; text in the target language is `TargetText`.

/** Text in the target language. Plain-Russian checks skip it; the web shows hints on it. */
@doc("TargetText: text in the target language")
scalar TargetText extends string;

/** One branch of the map: a short name and the block it leads to. */
model DigestMapItem {
  title: string;
  blockId: string;
}

/** A part of a table cell; `changed` marks the part of the stem that changes. */
model CellSegment {
  text: TargetText;
  changed: boolean;
}

model TableCell {
  segments: CellSegment[];
}

model DigestTable {
  /** Column headings, in Russian. */
  columns: string[];

  rows: TableCell[][];
}

/** A pair «target language → translation». */
model DigestExample {
  target: TargetText;
  translation: string;
}

/** One rule of the Material. */
model DigestBlock {
  /** Short id the map refers to, e.g. `b1`. */
  id: string;

  title: string;

  /** Paragraphs of the rule. */
  rules: string[];

  table?: DigestTable;
  examples: DigestExample[];
}

/** «как ошибаются → как правильно». */
model DigestMistake {
  wrong: TargetText;
  right: TargetText;

  /** Why, in one sentence. */
  note?: string;
}

model DigestWord {
  word: TargetText;
  translation: string;
  note?: string;
}

/** The Digest of one Material, by the Template «Карта материала». */
model Digest {
  /** «О чём материал»: two or three sentences. */
  about: string;

  /** «Карта материала». */
  map: DigestMapItem[];

  blocks: DigestBlock[];

  /** «Частые ошибки». */
  mistakes: DigestMistake[];

  /** «Слова». */
  words: DigestWord[];
}

// --- Topics and Digests ------------------------------------------------------

model TopicSummary {
  id: string;
  title: string;
  description: string;
}

model TopicList {
  items: TopicSummary[];
}

/** The latest Digest version of a Topic; the Learner never sees older ones. */
model TopicDigest {
  version: int32;

  /** Markdown; `[[source:<sourceId>]]` marks a reference to a Source text. */
  markdown: string;

  createdAt: utcDateTime;
}

/** A Source a Digest may cite. */
model DigestSource {
  sourceId: string;
  fileName: string;
  materialId: string;
}

model Topic {
  ...TopicSummary;
  profileId: string;
  digest?: TopicDigest;
  sources: DigestSource[];
}

model SourceText {
  sourceId: string;
  fileName: string;
  materialId: string;
  profileId: string;
  markdown: string;
}

@route("/profiles/{profileId}/topics")
@get
op listTopics(@path profileId: string): TopicList | UnauthorizedError | NotFoundError;

@route("/topics/{topicId}")
@get
op getTopic(@path topicId: string): Topic | UnauthorizedError | NotFoundError;

@route("/sources/{sourceId}/text")
@get
op getSourceText(@path sourceId: string): SourceText | UnauthorizedError | NotFoundError;

// --- Worker protocol (ADR 0003) ----------------------------------------------
// The worker sends `authorization: Bearer <WORKER_TOKEN>` and `x-worker-protocol: <version>`.

/** One Source to extract, leased to the worker until `leaseExpiresAt`. */
model WorkerJob {
  jobId: string;
  sourceId: string;
  kind: SourceKind;
  mimeType: string;
  fileName: string;
  size: int64;
  durationSeconds?: float64;

  /** Attempt number; send it back in `complete`. */
  attempt: int32;

  leaseExpiresAt: utcDateTime;

  /** Signed GET of the original file. */
  readUrl: string;

  /** Where to PUT the Source text (Markdown). */
  writeText: WriteLink;

  /** Audio and video only: where to PUT the extracted audio track (Opus in Ogg). */
  writeAudio?: WriteLink;

  /** PDF and images only: the vision model instruction from the Processing's Playbook edition. */
  visionPrompt?: string;
}

model ClaimJobRequest {
  /** Source kinds this worker can extract; a worker without a model key leaves out images and media. */
  kinds: SourceKind[];
}

/** What one model spent on a job; the API prices it and adds the cost to the Processing. */
model ModelUsage {
  /** Model id as sent to the provider. */
  `model`: string;

  /** Token-priced models (vision). */
  inputTokens?: int64;

  outputTokens?: int64;

  /** Minute-priced models (speech recognition): minutes of audio transcribed. */
  audioMinutes?: float64;
}

union JobOutcome {
  "success",
  "failure",
}

model CompleteJobRequest {
  attempt: int32;
  outcome: JobOutcome;

  /** Success: how the text was extracted, e.g. xberg, pandoc, whisper, vision. */
  method?: string;

  /** Success, audio and video: the audio track was saved through `writeAudio`. */
  audioSaved?: boolean;

  /** Failure: a machine-readable code. */
  code?: string;

  /** Failure: the reason in Russian, shown to the Learner. */
  reason?: string;

  /** Model calls of this attempt, on success and on failure alike. */
  usage?: ModelUsage[];
}

@route("/worker")
interface Worker {
  /** Leases the next job; 204 when there is none. */
  @route("/claim")
  @post
  claimJob(@header("x-worker-protocol") protocol: string, @body body: ClaimJobRequest):
    | WorkerJob
    | NoContentResponse
    | UnauthorizedError
    | UpgradeRequiredError;

  /** Reports the result; 409 when the lease was lost to a newer attempt. */
  @route("/jobs/{jobId}/complete")
  @post
  completeJob(
    @header("x-worker-protocol") protocol: string,
    @path jobId: string,
    @body body: CompleteJobRequest,
  ):
    | NoContentResponse
    | BadRequestError
    | UnauthorizedError
    | NotFoundError
    | ConflictError
    | UpgradeRequiredError;
}

// --- Team ---------------------------------------------------------------------
// Only the "team" role; others get 403.

/** One Processing scenario; the diagram itself is drawn from libs/flows. */
model FlowSummary {
  /** Machine id in libs/flows. */
  id: string;

  title: string;
  version: int32;
}

model FlowList {
  items: FlowSummary[];
}

@route("/team/flows")
@get
op teamListFlows(): FlowList | UnauthorizedError | ForbiddenError;

/** Code Checks of the Playbook (content/checks.yaml), validated by this model at generation. */
model CodeChecks {
  /** The whole Digest may have at most this many words, over every text field. */
  maxWords: int32;

  /** A Russian sentence may have at most this many words; text in the target language does not count. */
  maxSentenceWords: int32;

  /** Bureaucratese and every glossary _Avoid_ word (the generator adds the latter); Russian text only. */
  forbiddenWords: string[];
}

/** The Code Checks of the Playbook edition this API was built with. */
@route("/team/checks")
@get
op teamGetChecks(): CodeChecks | UnauthorizedError | ForbiddenError;

/** Work on a Material that calls a model (Processing or its Chat); every call is recorded under one of these. */
union ModelStep {
  "split",
  "reviewSplit",
  "digest",
  "update",
  "revise",
  "reviewDigest",
  "reviewUpdate",
  "textbookEdit",
  "reviewTextbookEdit",
  "chat",
  "transcribe",
  "vision",
}

/** Who made a model call: the Tutor, the Methodologist or the worker extracting Source texts. */
union ModelRole {
  "tutor",
  "methodologist",
  "worker",
}

/** Model calls of one step of one Material, summed. */
model StepCost {
  step: ModelStep;
  role: ModelRole;

  /** Models used in this step, as sent to the provider. */
  models: string[];

  calls: int32;
  inputTokens: int64;
  outputTokens: int64;

  /** Part of outputTokens the model spent reasoning, when the provider reports it. */
  reasoningTokens: int64;

  audioMinutes: float64;

  /** Millionths of a dollar. */
  costMicroUsd: int64;
}

model MaterialCost {
  materialId: string;
  title?: string;
  createdAt: utcDateTime;

  /**
   * The Material's running total, in millionths of a dollar. Equals the sum of its steps for
   * Materials processed since calls are recorded one by one; older ones have the total only.
   */
  costMicroUsd: int64;

  steps: StepCost[];

  /** Every recorded call, oldest first. */
  calls: ModelCall[];
}

/** One recorded model call. */
model ModelCall {
  step: ModelStep;
  role: ModelRole;
  `model`: string;
  inputTokens: int64;
  outputTokens: int64;
  reasoningTokens: int64;
  audioMinutes: float64;

  /** Millionths of a dollar. */
  costMicroUsd: int64;

  createdAt: utcDateTime;
}

model MaterialCostList {
  items: MaterialCost[];
}

/** The latest Materials of every Learner with their model costs by step. */
@route("/team/costs")
@get
op teamListCosts(): MaterialCostList | UnauthorizedError | ForbiddenError;
