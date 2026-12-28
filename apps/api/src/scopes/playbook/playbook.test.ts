// Runs in workerd with the real migrations (apps/api/vitest.config.ts): the revisions are in D1.
import { env as workerEnv } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type {
  SaveStandardsRequest,
  Standards,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { PLAYBOOK_EDITION } from "../../playbook.generated.ts";
import type { Env } from "../../shared/env.ts";
import {
  REPLY_LANGUAGE,
  currentEdition,
  embeddedPlaybook,
  fixCurrentEdition,
  getStandards,
  loadPlaybook,
  saveStandards,
  standardsFor,
  withVariants,
} from "./index.ts";

describe("embeddedPlaybook", () => {
  it("reads the files and the checks of the embedded edition", () => {
    const playbook = embeddedPlaybook();
    expect(playbook.edition).toBe(PLAYBOOK_EDITION);
    expect(playbook.file("content/methodologist/exercises.md")).toContain("Методист");
    expect(playbook.checks.forbiddenWords.length).toBeGreaterThan(0);
  });

  it("says which file is missing", () => {
    expect(() => embeddedPlaybook().file("content/none.md")).toThrow(/has no content\/none\.md/);
  });
});

describe("withVariants", () => {
  it("puts the protocol of local variants after an instruction", () => {
    const playbook = embeddedPlaybook();
    const chat = playbook.file("content/tutor/chat.md");
    const protocol = playbook.file("content/tutor/variants.md");
    expect(withVariants(playbook, "content/tutor/chat.md")).toBe(`${chat}\n\n${protocol}`);
    expect(protocol).toContain("уточните у преподавателя");
    expect(protocol).toContain("Главный вариант испанского языка");
  });
});

describe("standardsFor the embedded edition", () => {
  const playbook = embeddedPlaybook();
  const base = playbook.file("content/standards/base.md");

  it("names the reply language from one place", () => {
    expect(REPLY_LANGUAGE).toBe("ru");
    const text = standardsFor(playbook, { agent: "tutor", prompt: "chat.md", learnedLanguage: "" });
    expect(text).toContain("Write every word in Russian.");
    expect(text).not.toContain("{reply_language}");
    expect(text).toContain(base.split("\n")[0]!);
  });

  it("gives the Tutor «Правка чужого текста» only for a fix", () => {
    const revise = playbook.file("content/standards/revise.md").trim();
    const call = { learnedLanguage: "Английский" };
    expect(standardsFor(playbook, { agent: "tutor", prompt: "digest.md", ...call })).not.toContain(
      revise,
    );
    for (const prompt of ["digest-fix.md", "textbook-fix.md"] as const)
      expect(standardsFor(playbook, { agent: "tutor", prompt, ...call })).toBe(revise);
  });

  it("gives the Methodologist «Строгий регистр» and «База»", () => {
    const strict = playbook.file("content/standards/strict.md").trim();
    const methodologist = standardsFor(playbook, {
      agent: "methodologist",
      prompt: "exercises.md",
      learnedLanguage: "",
    });
    expect(methodologist).toContain(strict);
    expect(methodologist).toContain("Write every word in Russian.");
    const tutor = standardsFor(playbook, {
      agent: "tutor",
      prompt: "digest.md",
      learnedLanguage: "",
    });
    expect(tutor).not.toContain(strict);
  });

  it("adds the Serbian pack for a Serbian Profile only", () => {
    const serbian = playbook.file("content/standards/learned/sr.md").trim();
    const call = { agent: "tutor", prompt: "digest.md" } as const;
    expect(standardsFor(playbook, { ...call, learnedLanguage: "Сербский" })).toContain(serbian);
    expect(standardsFor(playbook, { ...call, learnedLanguage: "Английский" })).not.toContain(
      serbian,
    );
  });

  it("keeps the stop words out of the text, and the old rules file is gone", () => {
    const text = standardsFor(playbook, {
      agent: "tutor",
      prompt: "digest.md",
      learnedLanguage: "Сербский",
    });
    expect(playbook.checks.stopWords.length).toBeGreaterThan(0);
    for (const word of playbook.checks.stopWords) expect(text.toLowerCase()).not.toContain(word);
    expect(playbook.has("content/plain-russian.md")).toBe(false);
  });

  it("gives the old Russian rules to an edition without standards", () => {
    const files: Record<string, string> = { "content/plain-russian.md": "Простой русский." };
    const old = {
      has: (path: string) => path in files,
      file: (path: string) => files[path]!,
    };
    expect(
      standardsFor(
        { ...playbook, ...old },
        { agent: "tutor", prompt: "chat.md", learnedLanguage: "Сербский" },
      ),
    ).toBe("Простой русский.");
  });
});

describe("text standards in revisions", () => {
  const env = { DB: (workerEnv as unknown as Pick<Env, "DB">).DB } as Env;
  const playbook = embeddedPlaybook();
  const revisions = async () =>
    (await env.DB.prepare("SELECT count(*) AS n FROM playbook_standards").first<{ n: number }>())!
      .n;

  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM playbook_standards"),
      env.DB.prepare("DELETE FROM playbook_edition"),
    ]);
  });

  /** What the page would send back for the standards it read, with a change applied. */
  const requestOf = (
    read: Standards,
    change: (request: SaveStandardsRequest) => void = () => {},
  ): SaveStandardsRequest => {
    const request: SaveStandardsRequest = {
      baseRevision: read.revision,
      blocks: read.blocks.map(({ id, text, agents }) => ({ id, text, agents })),
      replyPacks: read.replyPacks.map(({ code, name, promptName, text, agents }) => ({
        code,
        name,
        promptName,
        text,
        agents,
      })),
      learnedPacks: read.learnedPacks.map(({ code, name, text, agents }) => ({
        code,
        name,
        text,
        agents,
      })),
      stopWords: read.stopWords,
    };
    change(request);
    return request;
  };

  const refused = async (change: (request: SaveStandardsRequest) => void) => {
    const read = await getStandards(env);
    const saved = await saveStandards(env, requestOf(read, change), "team-1");
    expect(saved.ok).toBe(false);
    expect(await revisions()).toBe(1);
    return saved as Extract<typeof saved, { ok: false }>;
  };

  it("writes revision 1 from the files, with the built-in Edition", async () => {
    expect(await revisions()).toBe(0);
    const read = await getStandards(env);
    expect(read.revision).toBe(1);
    expect(read.edition).toBe(PLAYBOOK_EDITION);
    expect(await currentEdition(env)).toBe(PLAYBOOK_EDITION);
    expect(await revisions()).toBe(1);
    const base = read.blocks.find((b) => b.id === "base")!;
    expect(base).toMatchObject({ name: "База", agents: ["tutor", "methodologist"] });
    expect(base.text).toBe(playbook.file("content/standards/base.md"));
    expect(base.tokens).toBeGreaterThan(0);
    expect(read.blocks.find((b) => b.id === "strict")!.agents).toEqual(["methodologist"]);
    expect(read.replyPacks[0]).toMatchObject({
      code: "ru",
      name: "Русский",
      promptName: "Russian",
    });
    expect(read.learnedPacks[0]).toMatchObject({ code: "sr", agents: ["tutor", "methodologist"] });
    expect(read.stopWords).toEqual(playbook.checks.stopWords);
    // A second read adds no revision.
    await getStandards(env);
    expect(await revisions()).toBe(1);
  });

  it("makes the next revision on a change, and keeps the old one as it was", async () => {
    const before = await getStandards(env);
    const oldRow = await env.DB.prepare(
      "SELECT * FROM playbook_standards WHERE revision = 1",
    ).first();
    const saved = await saveStandards(
      env,
      requestOf(before, (r) => {
        r.blocks.find((b) => b.id === "base")!.text = "Пишите просто.";
      }),
      "team-1",
    );
    expect(saved.ok).toBe(true);
    const now = (saved as { standards: Standards }).standards;
    expect(now.revision).toBe(2);
    expect(now.edition).not.toBe(PLAYBOOK_EDITION);
    expect(now.edition).toMatch(/^[0-9a-f]{64}$/);
    expect(await getStandards(env)).toEqual(now);
    expect(await currentEdition(env)).toBe(now.edition);
    expect(await revisions()).toBe(2);
    expect(
      await env.DB.prepare("SELECT * FROM playbook_standards WHERE revision = 1").first(),
    ).toEqual(oldRow);
    const saver = await env.DB.prepare(
      "SELECT created_by AS by FROM playbook_standards WHERE revision = 2",
    ).first<{ by: string }>();
    expect(saver!.by).toBe("team-1");
  });

  it("makes no revision when nothing changed, also when the stop words only need cleaning", async () => {
    const read = await getStandards(env);
    const same = await saveStandards(env, requestOf(read), "team-1");
    expect(same).toEqual({ ok: true, standards: read });
    const cleaned = await saveStandards(
      env,
      requestOf(read, (r) => {
        r.stopWords = [...r.stopWords.map((w) => w.toUpperCase()), "", "  ", r.stopWords[0]!];
      }),
      "team-1",
    );
    expect(cleaned).toEqual({ ok: true, standards: read });
    expect(await revisions()).toBe(1);
  });

  it("refuses a save made on an old revision", async () => {
    const first = await getStandards(env);
    const change = (r: SaveStandardsRequest) => {
      r.stopWords = [...r.stopWords, "новое слово"];
    };
    expect((await saveStandards(env, requestOf(first, change), "team-1")).ok).toBe(true);
    const stale = await saveStandards(
      env,
      requestOf(first, (r) => (r.stopWords = [])),
      "team-2",
    );
    expect(stale).toMatchObject({ ok: false, reason: "conflict" });
    expect(await revisions()).toBe(2);
    expect((await getStandards(env)).stopWords).toContain("новое слово");
  });

  it("refuses an empty text of an enabled block or pack, and a text that is too long", async () => {
    const empty = await refused((r) => (r.blocks.find((b) => b.id === "base")!.text = " \n"));
    expect(empty).toMatchObject({ reason: "invalid" });
    expect(empty.message).toContain("«База»");
    await refused((r) => (r.replyPacks[0]!.text = ""));
    await refused((r) => (r.learnedPacks[0]!.text = "я".repeat(4001)));
    await refused((r) => (r.blocks.find((b) => b.id === "revise")!.text = "x".repeat(4001)));
  });

  it("takes a text of 4000 characters, and an empty text of a block nobody gets", async () => {
    const read = await getStandards(env);
    const saved = await saveStandards(
      env,
      requestOf(read, (r) => {
        r.blocks.find((b) => b.id === "base")!.text = "x".repeat(4000);
        const revise = r.blocks.find((b) => b.id === "revise")!;
        revise.agents = [];
        revise.text = "";
      }),
      "team-1",
    );
    expect(saved.ok).toBe(true);
    const now = await getStandards(env);
    expect(now.blocks.find((b) => b.id === "revise")).toMatchObject({ text: "", agents: [] });
  });

  it("refuses a block that the agent cannot get, and a missing block", async () => {
    await refused((r) => (r.blocks.find((b) => b.id === "strict")!.agents = ["tutor"]));
    await refused((r) => (r.blocks.find((b) => b.id === "revise")!.agents = ["methodologist"]));
    await refused((r) => r.blocks.pop());
    await refused((r) => r.blocks.push({ ...r.blocks[0]! }));
  });

  it("refuses a bad pack code, a repeated code and a missing reply-language pack", async () => {
    for (const code of ["R", "russian", "r1", "Ру", ""])
      await refused((r) =>
        r.learnedPacks.push({ code, name: "Другой", text: "Текст", agents: [] }),
      );
    await refused((r) => r.learnedPacks.push({ ...r.learnedPacks[0]!, name: "Другой" }));
    await refused((r) => r.replyPacks.push({ ...r.replyPacks[0]!, name: "Другой" }));
    const noReply = await refused((r) => (r.replyPacks = []));
    expect(noReply.message).toContain(REPLY_LANGUAGE);
    await refused((r) => (r.replyPacks[0]!.code = "en"));
  });

  it("adds a pack, and never deletes one", async () => {
    const read = await getStandards(env);
    const saved = await saveStandards(
      env,
      requestOf(read, (r) => {
        r.learnedPacks.push({
          code: "en",
          name: "Английский",
          text: "Examples in English stay in English.",
          agents: ["tutor"],
        });
      }),
      "team-1",
    );
    expect(saved.ok).toBe(true);
    const now = await getStandards(env);
    expect(now.revision).toBe(2);
    expect(now.learnedPacks.map((p) => p.code)).toEqual(["sr", "en"]);
    expect(now.learnedPacks[1]).toMatchObject({ agents: ["tutor"] });
    const gone = await saveStandards(
      env,
      requestOf(now, (r) => (r.learnedPacks = r.learnedPacks.slice(1))),
      "team-1",
    );
    expect(gone).toMatchObject({ ok: false, reason: "invalid" });
    expect(await revisions()).toBe(2);
    // The pack takes effect in the prompts of the new Edition.
    const edition = await loadPlaybook(env, now.edition);
    const text = standardsFor(edition, {
      agent: "tutor",
      prompt: "digest.md",
      learnedLanguage: "Английский",
    });
    expect(text).toContain("Examples in English stay in English.");
  });

  it("cleans the stop words: drops empty lines, lower-cases, removes repeats", async () => {
    const read = await getStandards(env);
    const saved = await saveStandards(
      env,
      requestOf(read, (r) => {
        r.stopWords = ["  Ключевой ", "", "ВАЖНО отметить", "ключевой", "   "];
      }),
      "team-1",
    );
    expect(saved).toMatchObject({ ok: true });
    expect((await getStandards(env)).stopWords).toEqual(["ключевой", "важно отметить"]);
  });

  it("refuses more than 200 stop words and a word longer than 60 characters", async () => {
    await refused((r) => (r.stopWords = Array.from({ length: 201 }, (_, i) => `слово ${i}`)));
    await refused((r) => (r.stopWords = ["я".repeat(61)]));
    const read = await getStandards(env);
    const edge = await saveStandards(
      env,
      requestOf(read, (r) => {
        r.stopWords = [...Array.from({ length: 199 }, (_, i) => `слово ${i}`), "я".repeat(60)];
      }),
      "team-1",
    );
    expect(edge.ok).toBe(true);
  });

  it("fixes the current Edition, and a Processing keeps it through a later save", async () => {
    const started = await fixCurrentEdition(env, "no-material");
    expect(started).toBe(PLAYBOOK_EDITION);
    const read = await getStandards(env);
    await saveStandards(
      env,
      requestOf(read, (r) => {
        r.blocks.find((b) => b.id === "base")!.text = "Новая «База» для {reply_language}.";
        r.stopWords = ["новое стоп-слово"];
      }),
      "team-1",
    );

    const old = await loadPlaybook(env, started);
    expect(old.file("content/standards/base.md")).toBe(playbook.file("content/standards/base.md"));
    expect(old.checks.stopWords).toEqual(playbook.checks.stopWords);

    // A new Processing fixes the new Edition; the Edition is stored with its own files and checks.
    const next = await fixCurrentEdition(env, "no-material");
    expect(next).not.toBe(started);
    expect(next).toBe((await getStandards(env)).edition);
    const fresh = await loadPlaybook(env, next);
    expect(fresh.file("content/standards/base.md")).toBe("Новая «База» для {reply_language}.");
    expect(fresh.checks.stopWords).toEqual(["новое стоп-слово"]);
    expect(fresh.checks.forbiddenWords).toEqual(playbook.checks.forbiddenWords);
    expect(fresh.file("content/tutor/chat.md")).toBe(playbook.file("content/tutor/chat.md"));
    expect(fresh.has("content/standards/reply/ru.md")).toBe(true);
    expect(
      standardsFor(fresh, { agent: "tutor", prompt: "chat.md", learnedLanguage: "" }),
    ).toContain("Новая «База» для Russian.");
  });

  it("reads the current Edition before any Processing stored it", async () => {
    const read = await getStandards(env);
    await saveStandards(
      env,
      requestOf(read, (r) => (r.stopWords = ["раз"])),
      "team-1",
    );
    const edition = await currentEdition(env);
    const row = await env.DB.prepare("SELECT count(*) AS n FROM playbook_edition").first<{
      n: number;
    }>();
    expect(row!.n).toBe(0);
    expect((await loadPlaybook(env, edition)).checks.stopWords).toEqual(["раз"]);
    await expect(loadPlaybook(env, "0".repeat(64))).rejects.toThrow(/is not stored/);
  });

  it("reads an old Edition saved with no standards file and no stop words", async () => {
    await env.DB.prepare("INSERT INTO playbook_edition (edition, files, checks) VALUES (?, ?, ?)")
      .bind(
        "old",
        JSON.stringify({ "content/plain-russian.md": "Простой русский." }),
        JSON.stringify({
          maxWords: 300,
          maxSentenceWords: 20,
          forbiddenWords: [],
          maxEntryWords: 150,
        }),
      )
      .run();
    const old = await loadPlaybook(env, "old");
    expect(old.edition).toBe("old");
    expect(old.has("content/standards.json")).toBe(false);
    expect(old.checks.stopWords).toEqual([]);
    // An Edition with no protocol of local variants gives the instruction alone.
    expect(withVariants(old, "content/plain-russian.md")).toBe("Простой русский.");
    expect(
      standardsFor(old, { agent: "tutor", prompt: "chat.md", learnedLanguage: "Сербский" }),
    ).toBe("Простой русский.");
  });
});
