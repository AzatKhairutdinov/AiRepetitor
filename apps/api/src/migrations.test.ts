// A migration that changes tables with data in them must keep each row as it was.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

const FOLDER = `${import.meta.dirname}/../migrations`;
const FILES = readdirSync(FOLDER)
  .filter((file) => file.endsWith(".sql"))
  .sort();

function apply(db: DatabaseSync, files: readonly string[]) {
  for (const file of files)
    for (const statement of readFileSync(`${FOLDER}/${file}`, "utf8").split(
      "--> statement-breakpoint",
    ))
      db.exec(statement);
}

/** One row in each table that holds what a person has. */
const DATA = `
  insert into user (id, name, email) values ('u', 'Person', 'person@example.com');
  insert into profile (id, user_id, language) values ('p', 'u', 'es');
  insert into material (id, profile_id, status, title) values ('m', 'p', 'digestReady', 'Урок');
  insert into dictionary_topic (id, profile_id, title, position) values ('t', 'p', 'Дом', 0);
  insert into dictionary_word (id, profile_id, topic_id, word, word_key, translation)
    values ('w', 'p', 't', 'casa', 'casa', 'дом');
  insert into homework (material_id, content) values ('m', '{}');
`;
const TABLES = ["user", "profile", "material", "dictionary_word", "homework"];

describe("the migration of the Tutor's data", () => {
  it("keeps every account, profile, lesson, word and homework", () => {
    const at = FILES.findIndex((file) => file.endsWith("_zippy_spencer_smythe.sql"));
    const db = new DatabaseSync(":memory:");
    apply(db, FILES.slice(0, at));
    db.exec(DATA);
    const before = TABLES.map((table) => db.prepare(`select * from ${table}`).all());

    apply(db, [FILES[at]!]);

    TABLES.forEach((table, i) => {
      const rows = db.prepare(`select * from ${table}`).all();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ ...before[i]![0] });
    });
    // An existing notebook is a writable own one.
    expect(db.prepare("select classroom_id, read_only from profile").get()).toMatchObject({
      classroom_id: null,
      read_only: 0,
    });
  });
});
