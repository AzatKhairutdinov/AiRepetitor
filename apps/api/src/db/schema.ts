// Hand-written domain tables. Better Auth tables are generated into auth-schema.ts.
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { user } from "./auth-schema.ts";

export * from "./auth-schema.ts";

/** One Learner studying one language; the language is unique per Learner. */
export const profile = sqliteTable(
  "profile",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    language: text("language").notNull(),
    /**
     * The Material whose Digest goes into the Textbook now: Textbook edits of one Profile go
     * strictly one at a time, in upload order. Digests do not wait for it.
     */
    activeMaterialId: text("active_material_id"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    /**
     * A class notebook: the class whose lessons it holds. The one of the Tutor holds the lessons of
     * the class, the one of a member holds the copies given to them. Null: an own notebook.
     */
    classroomId: text("classroom_id").references(() => classroom.id),
    /** The name of the class of a former class notebook that is read-only; null otherwise. */
    formerClass: text("former_class"),
    /** A former class notebook beside an own one of its language: it takes no change. */
    readOnly: integer("read_only", { mode: "boolean" }).default(false).notNull(),
    /** The person was removed and has not marked the removal message as read. */
    removalMessageDue: integer("removal_message_due", { mode: "boolean" }).default(false).notNull(),
  },
  // Both are partial. Their conditions name the columns without the table: SQLite takes no other
  // form in an index.
  (table) => [
    uniqueIndex("profile_user_language_uq")
      .on(table.userId, table.language)
      .where(sql`classroom_id is null and read_only = 0`),
    uniqueIndex("profile_user_classroom_uq")
      .on(table.userId, table.classroomId)
      .where(sql`classroom_id is not null`),
  ],
);

// --- Classes: a Tutor, a class and its members ----------------------------------------------------

/** The e-mails that the product owner let into the Tutor side, before or after the sign-up. */
export const tutorAccess = sqliteTable("tutor_access", {
  /** In lower case, as the e-mail of an account is stored. */
  email: text("email").primaryKey(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

/** A class of a Tutor, with one language. */
export const classroom = sqliteTable(
  "classroom",
  {
    id: text("id").primaryKey(),
    tutorId: text("tutor_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    language: text("language").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [index("classroom_tutor_idx").on(table.tutorId)],
);

/** A learner of a class, as the Tutor added them by name. */
export const classMember = sqliteTable(
  "class_member",
  {
    id: text("id").primaryKey(),
    classroomId: text("classroom_id")
      .notNull()
      .references(() => classroom.id, { onDelete: "cascade" }),
    /** Null until the learner enters. */
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    /** The name the Tutor typed. */
    name: text("name").notNull(),
    /**
     * When the one entry link that works now ends. A new link sets a new time, so the older link
     * stops. A use clears it. Null: no link works.
     */
    linkExpiresAt: integer("link_expires_at", { mode: "timestamp_ms" }),
    /** When the Tutor removed the learner from the class. */
    removedAt: integer("removed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    index("class_member_classroom_idx").on(table.classroomId),
    index("class_member_user_idx").on(table.userId),
  ],
);

/** Everything a Learner sent in one upload. */
export const material = sqliteTable(
  "material",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id")
      .notNull()
      .references(() => profile.id, { onDelete: "cascade" }),
    title: text("title"),
    status: text("status").notNull(),
    /**
     * The Learner pressed «Всё равно разобрать»: all files are analysed, though none has anything
     * about the language, and the Digest holds only what they hold.
     */
    forced: integer("forced", { mode: "boolean" }).default(false).notNull(),
    /** Russian reason shown to the Learner when status is failed. */
    errorReason: text("error_reason"),
    /**
     * TextbookStatus of the contract: pending from the upload (it keeps the Material's place in the
     * Textbook queue), done or failed after the edit; null while the Material is in «ошибка».
     */
    textbookStatus: text("textbook_status"),
    /**
     * Russian reason shown to the Learner when not all the words of the lesson were taken into the
     * Dictionary; null otherwise.
     */
    wordsError: text("words_error"),
    /** Place in the Profile's Textbook queue: the upload, or the last «Повторить» of the edit. */
    textbookQueuedAt: integer("textbook_queued_at", { mode: "timestamp_ms" }),
    /** Playbook edition fixed when Processing started; every call of this Processing uses it. */
    playbookEdition: text("playbook_edition"),
    /**
     * Id of the Workflow run of this Material's Processing. A restart kills the run; the new one
     * has a new id, since a Workflow id cannot be used twice. Null for a Material from before this
     * column: its run has the id of `instanceId`.
     */
    processingRunId: text("processing_run_id"),
    /** Sum of model calls during Processing (each one is a model_call row), in millionths of a dollar. */
    costMicroUsd: integer("cost_micro_usd").default(0).notNull(),
    /** When Processing ended successfully (digestReady); originals expire 7 days later. */
    processedAt: integer("processed_at", { mode: "timestamp_ms" }),
    /**
     * «Сделать заново», apart from `status` and `textbookStatus`, which keep describing the old
     * content until the whole redo worked. «running»: the files are read and the new result is
     * made. «editing»: it waits for or takes its turn of the Textbook queue. «failed»: it waits for
     * «Повторить». «swapped»: the new content is in place and the Chat is not told yet. Null: none.
     */
    redoState: text("redo_state", { enum: ["running", "editing", "failed", "swapped"] }),
    /** Russian reason shown to the Learner when a redo failed. */
    redoReason: text("redo_reason"),
    /** The new Digest of a redo, kept aside until it replaces the one of `materialDigest`. */
    redoDigest: text("redo_digest"),
    /** JSON `RedoFacts`: what the redo knows of the old lesson and keeps for the Chat. */
    redoFacts: text("redo_facts"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    /**
     * The class lesson this is a copy of; null for any other lesson. No foreign key: the copy stays
     * with the learner.
     */
    originId: text("origin_id"),
    /** Of a class lesson: when the Tutor gave it first; null while the learners do not see it. */
    givenAt: integer("given_at", { mode: "timestamp_ms" }),
    /** Of a class lesson: given to the whole class, so a learner who joins later gets it too. */
    givenToAll: integer("given_to_all", { mode: "boolean" }).default(false).notNull(),
  },
  (table) => [
    // A notebook holds one copy of a class lesson.
    uniqueIndex("material_origin_profile_uq").on(table.originId, table.profileId),
  ],
);

/** The members that a class lesson was given to. */
export const lessonGiven = sqliteTable(
  "lesson_given",
  {
    materialId: text("material_id")
      .notNull()
      .references(() => material.id, { onDelete: "cascade" }),
    memberId: text("member_id")
      .notNull()
      .references(() => classMember.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.materialId, table.memberId] }),
    index("lesson_given_member_idx").on(table.memberId),
  ],
);

/**
 * Where an account stands in the entry of a new Learner: one row for each account, none before the
 * first save. It goes with the account.
 */
export const onboarding = sqliteTable("onboarding", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** OnboardingStep of the contract. */
  step: text("step").notNull(),
  /** LanguageCode of the contract; null before the choice. */
  language: text("language"),
  /** The first lesson; null with no lesson, also after the Learner deleted it. */
  materialId: text("material_id").references(() => material.id, { onDelete: "set null" }),
});

/** One file within a Material. */
export const source = sqliteTable("source", {
  id: text("id").primaryKey(),
  materialId: text("material_id")
    .notNull()
    .references(() => material.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  fileName: text("file_name").notNull(),
  kind: text("kind").notNull(),
  mimeType: text("mime_type").notNull(),
  size: integer("size").notNull(),
  durationSeconds: real("duration_seconds"),
  status: text("status").notNull(),
  errorReason: text("error_reason"),
  /**
   * The check of the read file: «fits» or «skipped» (nothing about the language, so the Digest
   * leaves it out). Empty while it is not judged.
   */
  relevance: text("relevance", { enum: ["fits", "skipped"] }),
  /** R2 key of the original file. */
  originalKey: text("original_key").notNull(),
  /** Set when the expiry removed the original; the Source can no longer be extracted again. */
  originalDeletedAt: integer("original_deleted_at", { mode: "timestamp_ms" }),
});

/**
 * A Material deleted before it was ready: the browser or a read still running may send files, so a
 * later cleanup deletes what is under its `originals/`, `texts/` and `audio/` folders again. No
 * foreign key: the Material is gone.
 */
export const uploadPurge = sqliteTable("upload_purge", {
  materialId: text("material_id").primaryKey(),
  /** When the Material was deleted. */
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

/** Text the system got out of a Source; the Tutor reads it, the Learner does not. */
export const sourceText = sqliteTable("source_text", {
  sourceId: text("source_id")
    .primaryKey()
    .references(() => source.id, { onDelete: "cascade" }),
  /** R2 key of the Markdown text. */
  textKey: text("text_key").notNull(),
  /** How it was extracted, e.g. xberg, pandoc, whisper, vision. */
  method: text("method").notNull(),
  /** R2 key of the audio track, for audio and video. */
  audioKey: text("audio_key"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

/** A worker job: extract one Source. State follows the sourceExtraction machine. */
export const job = sqliteTable("job", {
  /** Same as the Source id: one job per Source. */
  id: text("id")
    .primaryKey()
    .references(() => source.id, { onDelete: "cascade" }),
  materialId: text("material_id")
    .notNull()
    .references(() => material.id, { onDelete: "cascade" }),
  state: text("state").notNull(),
  machineVersion: integer("machine_version").notNull(),
  attempts: integer("attempts").default(0).notNull(),
  /** `attempts` at the last «Повторить»; a Source gets 3 leases counted from here. */
  attemptsBase: integer("attempts_base").default(0).notNull(),
  leaseExpiresAt: integer("lease_expires_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

/** Current snapshot of a Material's Processing flow. */
export const materialFlow = sqliteTable("material_flow", {
  materialId: text("material_id")
    .primaryKey()
    .references(() => material.id, { onDelete: "cascade" }),
  machine: text("machine").notNull(),
  machineVersion: integer("machine_version").notNull(),
  /** PersistedFlow as JSON. */
  snapshot: text("snapshot").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

/** Log of flow transitions: who, from which state, to which, when. */
export const flowTransition = sqliteTable("flow_transition", {
  id: text("id").primaryKey(),
  materialId: text("material_id")
    .notNull()
    .references(() => material.id, { onDelete: "cascade" }),
  /** sourceExtraction transitions also carry the Source. */
  sourceId: text("source_id"),
  machine: text("machine").notNull(),
  fromState: text("from_state"),
  toState: text("to_state").notNull(),
  owner: text("owner").notNull(),
  event: text("event").notNull(),
  at: integer("at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

/** The Playbook files of one edition, kept so a Processing finishes on the edition it started with. */
export const playbookEdition = sqliteTable("playbook_edition", {
  edition: text("edition").primaryKey(),
  /** JSON object: path → content. */
  files: text("files").notNull(),
  /** JSON CodeChecks of this edition (validated, with the glossary _Avoid_ words). */
  checks: text("checks").notNull().default("null"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

/**
 * The text standards of the Playbook (ADR 0022): one row per saved revision, never edited or
 * deleted. The current revision is the largest. Revision 1 is written from `content/standards*`.
 */
export const playbookStandards = sqliteTable("playbook_standards", {
  revision: integer("revision").primaryKey(),
  /** JSON object: block id → text of «База», «Правка чужого текста» and «Строгий регистр». */
  blocks: text("blocks").notNull(),
  /** JSON list of reply packs: code, name, promptName and text. */
  replyPacks: text("reply_packs").notNull(),
  /** JSON list of learned packs: code, name and text. */
  learnedPacks: text("learned_packs").notNull(),
  /** JSON object: per agent, the blocks and the packs (by code) it gets. */
  assignments: text("assignments").notNull(),
  /** JSON list of stop words, lower case, with no repeats. */
  stopWords: text("stop_words").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
  /** Id of the Team member who saved it; null for revision 1, which comes from the files. */
  createdBy: text("created_by"),
});

/**
 * The Digest of a Material: one per Material, written once by its Processing; a new Processing
 * of the same Material replaces it.
 */
export const materialDigest = sqliteTable("material_digest", {
  materialId: text("material_id")
    .primaryKey()
    .references(() => material.id, { onDelete: "cascade" }),
  /** JSON by the contract model Digest. */
  digest: text("digest").notNull(),
  /** Playbook edition the Digest was written by. */
  playbookEdition: text("playbook_edition").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

/** One model call made for a Material (its Processing or Chat), for the Team to see what the money went on. Not shown to the Learner. */
export const modelCall = sqliteTable(
  "model_call",
  {
    id: text("id").primaryKey(),
    materialId: text("material_id")
      .notNull()
      .references(() => material.id, { onDelete: "cascade" }),
    /** tutor | methodologist | worker */
    role: text("role").notNull(),
    /** A ModelStep of the contract, e.g. digest or transcribe. */
    step: text("step").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").default(0).notNull(),
    outputTokens: integer("output_tokens").default(0).notNull(),
    /** Part of outputTokens spent reasoning, when the provider reports it. */
    reasoningTokens: integer("reasoning_tokens").default(0).notNull(),
    audioMinutes: real("audio_minutes").default(0).notNull(),
    /** Millionths of a dollar; also added to material.cost_micro_usd in the same batch. */
    costMicroUsd: integer("cost_micro_usd").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [index("model_call_material_idx").on(table.materialId)],
);

/** Check Report: one per check of one draft (Code Checks or Methodologist). Not shown to the Learner. */
export const checkReport = sqliteTable("check_report", {
  id: text("id").primaryKey(),
  materialId: text("material_id")
    .notNull()
    .references(() => material.id, { onDelete: "cascade" }),
  /** codeChecks | methodologist (of the Digest) | textbookCodeChecks | textbookMethodologist */
  kind: text("kind").notNull(),
  /** Revision round the draft belongs to (0 before any revision). */
  round: integer("round").notNull(),
  passed: integer("passed", { mode: "boolean" }).notNull(),
  /** JSON: Code Check violations or Methodologist errors. */
  findings: text("findings").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

/**
 * A version of one Processing that the Methodologist reviewed: the draft (round 0) or the draft
 * after a revision round. The row id is derived from the run, the flow and the round, so a repeated
 * step writes it once. Shown to the Team only.
 */
export const processingVersion = sqliteTable(
  "processing_version",
  {
    id: text("id").primaryKey(),
    materialId: text("material_id")
      .notNull()
      .references(() => material.id, { onDelete: "cascade" }),
    /** One run of one flow: the Material's Workflow run and the flow's step prefix. */
    run: text("run").notNull(),
    /** digest | textbook (ProcessingFlow of the contract). */
    flow: text("flow", { enum: ["digest", "textbook"] }).notNull(),
    /** Revision round the version belongs to (0 before any revision). */
    round: integer("round").notNull(),
    /** JSON: the Digest or the Textbook edit as it was reviewed. */
    content: text("content").notNull(),
    /** JSON ReviewError[]: the Methodologist's findings. */
    errors: text("errors").notNull(),
    /** JSON string[]: the Code Check violations that were left. */
    violations: text("violations").notNull(),
    /** Weighted error score (content/weights.yaml); the lower the better. */
    score: integer("score").notNull(),
    /** The Methodologist found no error. */
    accepted: integer("accepted", { mode: "boolean" }).notNull(),
    /** The version that was saved or applied. */
    chosen: integer("chosen", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [index("processing_version_material_idx").on(table.materialId)],
);

/** One Message in the Chat of a Material. The id is derived from the flow step, so a replay writes it once. */
export const message = sqliteTable(
  "message",
  {
    id: text("id").primaryKey(),
    materialId: text("material_id")
      .notNull()
      .references(() => material.id, { onDelete: "cascade" }),
    author: text("author", { enum: ["tutor", "learner"] }).notNull(),
    text: text("text").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [index("message_material_idx").on(table.materialId, table.createdAt)],
);

// --- Textbook of a Profile: Section (a Playbook key) → Topic → Entry → Angle ---------------------

/** A Topic of the Textbook within a Section. */
export const textbookTopic = sqliteTable(
  "textbook_topic",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id")
      .notNull()
      .references(() => profile.id, { onDelete: "cascade" }),
    /** TextbookSectionKey of the contract. */
    section: text("section").notNull(),
    title: text("title").notNull(),
    position: integer("position").notNull(),
    /** The Topic of a class notebook this is a copy of; null for any other Topic. */
    originId: text("origin_id"),
  },
  (table) => [
    index("textbook_topic_profile_idx").on(table.profileId),
    index("textbook_topic_origin_idx").on(table.originId),
  ],
);

/**
 * An Entry of a Topic: a short rule, one or two examples and, when it has them, a table, a view and
 * exceptions. An Entry with no view is an old sheet.
 */
export const textbookEntry = sqliteTable(
  "textbook_entry",
  {
    id: text("id").primaryKey(),
    topicId: text("topic_id")
      .notNull()
      .references(() => textbookTopic.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** JSON string[]: paragraphs of the rule. */
    rule: text("rule").notNull(),
    /** JSON DigestTable, or null. */
    tableJson: text("table_json"),
    /** JSON DigestExample[]. */
    examples: text("examples").notNull(),
    /** JSON RuleView, or null. */
    viewJson: text("view_json"),
    /** JSON string[] of the exception lines, or null. */
    exceptions: text("exceptions"),
    /**
     * JSON TableRow[]: the tenses that the rule teaches; null until they are recorded
     * (textbook/ruleTenses.ts, ADR 0053).
     */
    tenses: text("tenses"),
    position: integer("position").notNull(),
    /** The Entry of a class notebook this is a copy of; null for any other Entry. */
    originId: text("origin_id"),
    /**
     * A short name of the usual mistake against the rule, as «Путает set и estar»; null when the
     * rule has none, and then its title stands for it.
     */
    mistakeName: text("mistake_name"),
  },
  (table) => [
    index("textbook_entry_topic_idx").on(table.topicId),
    index("textbook_entry_origin_idx").on(table.originId),
  ],
);

/** Materials the rule, table and examples of an Entry came from. Not shown to the Learner. */
export const textbookEntrySource = sqliteTable(
  "textbook_entry_source",
  {
    entryId: text("entry_id")
      .notNull()
      .references(() => textbookEntry.id, { onDelete: "cascade" }),
    materialId: text("material_id")
      .notNull()
      .references(() => material.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.entryId, table.materialId] })],
);

/** One explanation of an Entry, from one Material; a Material has at most one per Entry. */
export const textbookAngle = sqliteTable(
  "textbook_angle",
  {
    entryId: text("entry_id")
      .notNull()
      .references(() => textbookEntry.id, { onDelete: "cascade" }),
    /** The Material it came from; never shown to the Learner. */
    materialId: text("material_id")
      .notNull()
      .references(() => material.id, { onDelete: "cascade" }),
    heading: text("heading").notNull(),
    text: text("text").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.entryId, table.materialId] })],
);

/** «См. также»: from one Entry to another. */
export const textbookLink = sqliteTable(
  "textbook_link",
  {
    entryId: text("entry_id")
      .notNull()
      .references(() => textbookEntry.id, { onDelete: "cascade" }),
    seeAlsoId: text("see_also_id")
      .notNull()
      .references(() => textbookEntry.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.entryId, table.seeAlsoId] })],
);

/** The Textbook edit applied after a Material's Digest, as the Tutor wrote it; for the Team. */
export const textbookEdit = sqliteTable("textbook_edit", {
  materialId: text("material_id")
    .primaryKey()
    .references(() => material.id, { onDelete: "cascade" }),
  /** JSON by the contract model TextbookEdit. */
  edit: text("edit").notNull(),
  playbookEdition: text("playbook_edition").notNull(),
  /** The Workflow run that applied it: a repeated step of that run applies nothing again. */
  applyKey: text("apply_key").notNull(),
  /** JSON string[]: titles of the Entries it touched, for the Chat. */
  touched: text("touched").notNull(),
  /**
   * JSON Digest the edit was made from: what this Material put into the Textbook. A new
   * Processing of the Material replaces that with its new Digest.
   */
  digest: text("digest"),
  appliedAt: integer("applied_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

/** One check of a rule that the Learner asked for with «Здесь ошибка». The note is not kept. */
export const ruleCheck = sqliteTable(
  "rule_check",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id")
      .notNull()
      .references(() => profile.id, { onDelete: "cascade" }),
    /** The lesson the cost counts on: that of the rule, or the first one of a rule of «Учебник». */
    materialId: text("material_id")
      .notNull()
      .references(() => material.id, { onDelete: "cascade" }),
    /** The pressed rule: the id of an Entry, or the Material and the block of a lesson. */
    ruleRef: text("rule_ref").notNull(),
    /** running | fixed | right | failed. */
    status: text("status").notNull(),
    /** What the model told the Learner. */
    answer: text("answer"),
    /** JSON of the stored texts that a fix changed, as they were and as it wrote them. */
    beforeJson: text("before_json"),
    afterJson: text("after_json"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    /** When «Вернуть, как было» took the fix back. */
    undoneAt: integer("undone_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("rule_check_profile_idx").on(table.profileId, table.createdAt),
    index("rule_check_material_idx").on(table.materialId),
  ],
);

/**
 * The translation of a word that a Learner tapped in a lesson (scopes/textbook/wordTranslate.ts):
 * one for each place of a word in a phrase of a Profile. It goes with the lesson that paid for it.
 */
export const wordTranslation = sqliteTable(
  "word_translation",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id")
      .notNull()
      .references(() => profile.id, { onDelete: "cascade" }),
    materialId: text("material_id")
      .notNull()
      .references(() => material.id, { onDelete: "cascade" }),
    /** The phrase the word stands in, with its spaces made even. */
    phraseKey: text("phrase_key").notNull(),
    /** The number of the word among the words of the phrase, from 0. */
    wordPosition: integer("word_position").notNull(),
    /** JSON of the answer (`WordTranslationAnswer` of the contract); null: no answer came. */
    answer: text("answer"),
    /** The model calls for this word on the day of `createdAt`: the daily limit adds them up. */
    calls: integer("calls").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    uniqueIndex("word_translation_word_uq").on(
      table.profileId,
      table.phraseKey,
      table.wordPosition,
    ),
    index("word_translation_day_idx").on(table.profileId, table.createdAt),
    index("word_translation_material_idx").on(table.materialId),
  ],
);

// --- Dictionary of a Profile: Topic → word; the Materials each word came from ----------------------

/** A Topic of the Dictionary. */
export const dictionaryTopic = sqliteTable(
  "dictionary_topic",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id")
      .notNull()
      .references(() => profile.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** The order the Topics were made in. */
    position: integer("position").notNull(),
    /** Marks a fixed Topic and «Разобрать» (shared/topics.ts); null for an older Topic. */
    key: text("key"),
    /** The Topic of a class notebook this is a copy of; null for any other Topic. */
    originId: text("origin_id"),
  },
  (table) => [
    index("dictionary_topic_origin_idx").on(table.originId),
    index("dictionary_topic_profile_idx").on(table.profileId),
    uniqueIndex("dictionary_topic_profile_key_idx").on(table.profileId, table.key),
  ],
);

/** A word of the Dictionary: one record in a Profile. */
export const dictionaryWord = sqliteTable(
  "dictionary_word",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id")
      .notNull()
      .references(() => profile.id, { onDelete: "cascade" }),
    topicId: text("topic_id")
      .notNull()
      .references(() => dictionaryTopic.id, { onDelete: "cascade" }),
    /** Without its article. */
    word: text("word").notNull(),
    /** The word in lower case without its article: what makes it one record. */
    wordKey: text("word_key").notNull(),
    /** Several translations are joined by «; ». */
    translation: text("translation").notNull(),
    article: text("article"),
    preposition: text("preposition"),
    example: text("example"),
    /** When the Learner pressed «Уже знаю»; «Тренажёр» does not ask such a word. */
    knownAt: integer("known_at", { mode: "timestamp_ms" }),
    /**
     * The «я» form of a verb as the Learner reads it: «yo conduzco», «me pongo». No value: the word
     * is not checked yet. An empty text: checked, with no form to show.
     */
    form: text("form"),
    /**
     * No «Слова» list of a lesson's Digest holds the word (ADR 0033). The app does not read the
     * mark now: it kept these words out of the pictures (ADR 0074).
     */
    extra: integer("extra", { mode: "boolean" }).default(false).notNull(),
    /**
     * The title of the Topic the word was in before the Learner first moved it by hand. No value: not
     * moved, or moved back there. A lesson made again does not drop a moved word (ADR 0035).
     */
    topicBeforeMove: text("topic_before_move"),
    /**
     * The part of speech of the word: one of `PartOfSpeech` of the contract, or «other». No value:
     * not asked yet, and a job asks for it.
     */
    partOfSpeech: text("part_of_speech"),
    /** The Learner added it with «В словарь»: a lesson made again does not drop it. */
    addedByLearner: integer("added_by_learner", { mode: "boolean" }).default(false).notNull(),
    /** The word of a class notebook this is a copy of; null for any other word. */
    originId: text("origin_id"),
  },
  (table) => [
    index("dictionary_word_origin_idx").on(table.originId),
    uniqueIndex("dictionary_word_profile_key_uq").on(table.profileId, table.wordKey),
    index("dictionary_word_topic_idx").on(table.topicId),
  ],
);

/** Materials a word came from; a word with none left goes. Not shown to the Learner. */
export const dictionaryWordSource = sqliteTable(
  "dictionary_word_source",
  {
    wordId: text("word_id")
      .notNull()
      .references(() => dictionaryWord.id, { onDelete: "cascade" }),
    materialId: text("material_id")
      .notNull()
      .references(() => material.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.wordId, table.materialId] })],
);

/** Settings the Team changes in the Team Console, one row per key; a missing row means the default. */
export const setting = sqliteTable("setting", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

/**
 * The table of the forms of a verb, one for all Learners (ADR 0050, 0051). A background job
 * prepares it from the stored sources; no model writes a form.
 */
export const verbForm = sqliteTable(
  "verb_form",
  {
    id: text("id").primaryKey(),
    language: text("language").notNull(),
    /** The infinitive, as «Словарь» keys the word: «ponerse». */
    verb: text("verb").notNull(),
    /**
     * The translation the set of forms was picked for, when the verb has two sets. Empty: the verb
     * has one table, whatever it means.
     */
    meaning: text("meaning").notNull(),
    /** The forms by tense, and by person in each tense; null while the table is not ready. */
    forms: text("forms", { mode: "json" }).$type<Record<string, readonly string[]>>(),
    /** The verb of the other aspect, as the source names it; none for Spanish. */
    pair: text("pair"),
    /** Where the forms come from; null while the table is not ready. */
    source: text("source"),
    state: text("state", { enum: ["ready", "missing"] }).notNull(),
    /** Russian text for the Team: what a table that is not ready lacks. */
    missing: text("missing"),
    /**
     * One checked sentence with a form of a tense, with its translation, by tense; no key: none yet
     * (textbook/verbExamples.ts, ADR 0054).
     */
    examples: text("examples", { mode: "json" }).$type<
      Record<string, { sentence: string; translation: string }>
    >(),
    /** When the job tried to prepare the table last. */
    triedAt: integer("tried_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("verb_form_language_verb_meaning_uq").on(table.language, table.verb, table.meaning),
  ],
);

// --- «Тренажёр»: the sessions of a Profile, their answers and what the Learner knows --------------

/** One session of «Тренажёр». */
export const workout = sqliteTable(
  "workout",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id")
      .notNull()
      .references(() => profile.id, { onDelete: "cascade" }),
    /** The time the Learner chose: 10, 30 or 60. */
    minutes: integer("minutes").notNull(),
    /** Seconds the session screen was visible, as the browser last said. */
    activeSeconds: integer("active_seconds").default(0).notNull(),
    /** The number of the last task given. */
    taskNo: integer("task_no").default(0).notNull(),
    /** JSON of the last task given, with its right answer and, once answered, the verdict. */
    task: text("task"),
    /** The session gives no more «Переведите вслух»: the Learner does not speak, or nothing hears. */
    voiceOff: integer("voice_off", { mode: "boolean" }).default(false).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [index("workout_profile_idx").on(table.profileId)],
);

/** One answer: what the Learner did with one word or one rule of one task. */
export const workoutAnswer = sqliteTable(
  "workout_answer",
  {
    id: text("id").primaryKey(),
    workoutId: text("workout_id")
      .notNull()
      .references(() => workout.id, { onDelete: "cascade" }),
    /** The word the answer is about; null for a rule task. */
    wordId: text("word_id").references(() => dictionaryWord.id, { onDelete: "cascade" }),
    /** The Entry the answer is about; null for a word task. */
    entryId: text("entry_id").references(() => textbookEntry.id, { onDelete: "cascade" }),
    /** The number of the task in its session. «Найди пары» has one row for each word. */
    taskNo: integer("task_no").notNull(),
    exercise: text("exercise").notNull(),
    correct: integer("correct", { mode: "boolean" }).notNull(),
    hintUsed: integer("hint_used", { mode: "boolean" }).default(false).notNull(),
    /** This right answer moved the word to the writing level. */
    reachedWriting: integer("reached_writing", { mode: "boolean" }).default(false).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    uniqueIndex("workout_answer_task_word_uq").on(table.workoutId, table.taskNo, table.wordId),
    index("workout_answer_word_idx").on(table.wordId),
    index("workout_answer_entry_idx").on(table.entryId),
  ],
);

/** One model call made for a session, for the Team to see what the money went on. */
export const workoutModelCall = sqliteTable(
  "workout_model_call",
  {
    id: text("id").primaryKey(),
    workoutId: text("workout_id")
      .notNull()
      .references(() => workout.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    step: text("step").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").default(0).notNull(),
    outputTokens: integer("output_tokens").default(0).notNull(),
    /** The length of the recording that a speech call hears. */
    audioMinutes: real("audio_minutes").default(0).notNull(),
    /** Millionths of a dollar. */
    costMicroUsd: integer("cost_micro_usd").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [index("workout_model_call_workout_idx").on(table.workoutId)],
);

/** How well the Learner knows one word. */
export const wordProgress = sqliteTable("word_progress", {
  wordId: text("word_id")
    .primaryKey()
    .references(() => dictionaryWord.id, { onDelete: "cascade" }),
  /** «recognise», «build» or «write». A word with no row is at «recognise». */
  level: text("level", { enum: ["recognise", "build", "write"] }).notNull(),
  /** When the word is due again: the start of a day in UTC. */
  dueAt: integer("due_at", { mode: "timestamp_ms" }),
  /** Mistakes in a row. After two the Learner chooses the translation again. */
  mistakes: integer("mistakes").default(0).notNull(),
  /** How far the word is on the way of 1, 3, 7, 14 and 30 days: 0 before its first right answer. */
  intervalStep: integer("interval_step").default(0).notNull(),
});

/** When one rule of the Textbook is due again. */
export const ruleProgress = sqliteTable("rule_progress", {
  entryId: text("entry_id")
    .primaryKey()
    .references(() => textbookEntry.id, { onDelete: "cascade" }),
  /** How many steps of the return dates the rule has passed. */
  intervalStep: integer("interval_step").default(0).notNull(),
  dueAt: integer("due_at", { mode: "timestamp_ms" }),
});

/**
 * «Домашка» of one lesson (ADR 0061): made once, at the first opening. It goes with its lesson or
 * Profile.
 */
export const homework = sqliteTable("homework", {
  materialId: text("material_id")
    .primaryKey()
    .references(() => material.id, { onDelete: "cascade" }),
  /** JSON of the three parts with their right answers; null until a try gave a usable homework. */
  content: text("content"),
  /** JSON of what the Learner has written; a checked part holds only its right forms. */
  answers: text("answers").default("{}").notNull(),
  /** JSON of the checked parts; a part with no result is not checked yet. */
  results: text("results").default("{}").notNull(),
  /** The tries to make it that the app paid for. */
  makeTries: integer("make_tries").default(0).notNull(),
  /** When a try that runs now claimed the row; an old claim counts as a failed try. */
  makingSince: integer("making_since", { mode: "timestamp_ms" }),
  /** Russian reason of the last failed try. */
  makeError: text("make_error"),
  /** Millionths of a dollar of all checks; a check reserves its most before the call. */
  checkCostMicroUsd: integer("check_cost_micro_usd").default(0).notNull(),
  /** When all three parts were checked. */
  doneAt: integer("done_at", { mode: "timestamp_ms" }),
});

/**
 * What the model wrote about one word, kept to use it again. Of kind «sentence»: a new sentence with
 * the word and its Russian, from which code makes tasks. Of kind «description», «question» and
 * «link»: what «Подсказка» shows, see scopes/workouts/wordHelp.ts. Of kind «reply»: a question
 * with the word, its Russian and a sample reply, see scopes/workouts/replies.ts. Rows of kind
 * «picture» stay from the pictures of meanings; the app does not use them (ADR 0074).
 */
export const wordTask = sqliteTable(
  "word_task",
  {
    id: text("id").primaryKey(),
    wordId: text("word_id")
      .notNull()
      .references(() => dictionaryWord.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    /** JSON of what `kind` says. */
    body: text("body").notNull(),
    /** Hash of what the text was written from. */
    sourceHash: text("source_hash").notNull(),
    playbookEdition: text("playbook_edition").notNull(),
  },
  (table) => [index("word_task_word_idx").on(table.wordId)],
);

/**
 * The picture of one meaning of a word, shared by all Learners and languages (ADR 0030). The data
 * stays, and the app does not use it (ADR 0074).
 */
export const picture = sqliteTable(
  "picture",
  {
    id: text("id").primaryKey(),
    /** In English, such as `bank (building for money)`. */
    meaning: text("meaning").notNull(),
    /** thing | action | colour | other, as the Tutor marked the meaning. No value: no mark. */
    subject: text("subject"),
    /** One English sentence that says what to draw. */
    sentence: text("sentence").notNull(),
    /** JSON: the English names of the things that look like this one. */
    similar: text("similar").notNull(),
    /** JSON: the Russian translations of the words that led to the meaning. */
    translations: text("translations").notNull(),
    /** The drawing in storage: the passed one, or one that waits for its check. */
    fileKey: text("file_key"),
    /** waiting | passed | refused */
    state: text("state").default("waiting").notNull(),
    /** How many drawings were made. */
    drawings: integer("drawings").default(0).notNull(),
    /** Millionths of a dollar spent on the drawings and the checks. */
    spentMicroUsd: integer("spent_micro_usd").default(0).notNull(),
    /** A check saw letters in a drawing: each later drawing is asked for with no writing. */
    refusedForLetters: integer("refused_for_letters", { mode: "boolean" }).default(false).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [uniqueIndex("picture_meaning_idx").on(table.meaning)],
);

/**
 * The one redraw of a picture drawn before the pen style (ADR 0068). The migration that made the
 * table wrote its only rows: one for each picture that had a file. A later migration opened 14 of
 * them for one more try (ADR 0069). The data stays, and the app does not use it (ADR 0074).
 */
export const pictureRedraw = sqliteTable("picture_redraw", {
  pictureId: text("picture_id")
    .primaryKey()
    .references(() => picture.id, { onDelete: "cascade" }),
  /** The new drawing that waits for its check. */
  fileKey: text("file_key"),
  /** How many new drawings were made. */
  drawings: integer("drawings").default(0).notNull(),
  /** Millionths of a dollar spent on the new drawings and their checks, in this try. */
  spentMicroUsd: integer("spent_micro_usd").default(0).notNull(),
  /** Spent in an earlier try: it counts in the limit of all redraws only. */
  earlierMicroUsd: integer("earlier_micro_usd").default(0).notNull(),
  /** Nothing more is paid for: a new drawing passed, or none is left. */
  done: integer("done", { mode: "boolean" }).default(false).notNull(),
});

/** A written task about one rule, kept to use it again. */
export const ruleTask = sqliteTable(
  "rule_task",
  {
    id: text("id").primaryKey(),
    entryId: text("entry_id")
      .notNull()
      .references(() => textbookEntry.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    /** JSON of the task. */
    body: text("body").notNull(),
    /** Hash of the Entry the task was written from. */
    sourceHash: text("source_hash").notNull(),
    playbookEdition: text("playbook_edition").notNull(),
  },
  (table) => [index("rule_task_entry_idx").on(table.entryId)],
);

// --- Mistakes of the learners of a class ----------------------------------------------------------

/**
 * One wrong answer of a member in their class notebook, for «Журнал» of the Tutor. A person without
 * a class has none. A rule or a word that goes takes its mistakes with it.
 */
export const mistake = sqliteTable(
  "mistake",
  {
    id: text("id").primaryKey(),
    memberId: text("member_id")
      .notNull()
      .references(() => classMember.id, { onDelete: "cascade" }),
    /** The Entry of «Учебник» of the member that the answer broke; null for a word alone. */
    ruleId: text("rule_id").references(() => textbookEntry.id, { onDelete: "cascade" }),
    /** The word of «Словарь» of the member that the answer missed; null for a rule alone. */
    wordId: text("word_id").references(() => dictionaryWord.id, { onDelete: "cascade" }),
    /** A short phrase with the mistake, never a whole letter. */
    wrong: text("wrong_form").notNull(),
    right: text("right_form").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    index("mistake_member_idx").on(table.memberId, table.createdAt),
    // The delete of the old mistakes reads by time alone.
    index("mistake_created_idx").on(table.createdAt),
    index("mistake_rule_idx").on(table.ruleId),
    index("mistake_word_idx").on(table.wordId),
  ],
);
