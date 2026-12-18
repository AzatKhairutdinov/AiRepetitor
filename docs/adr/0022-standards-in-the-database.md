# The text standards live in the database as revisions; the other Playbook files stay in the repository

[ADR 0005](0005-playbook-in-repo.md) says the whole Playbook changes by pull request. This record changes that rule for one part: the **text standards**. They are the blocks «База», «Правка чужого текста» and «Строгий регистр», the language packs, the switches that say which agent gets which block or pack, and the stop words. The Team edits them through the API (`GET` and `PUT /team/standards`), and a page of the team console will use it. Every other file of `content/` (templates, instructions, Code Checks, weights) and `GLOSSARY.md` still change by pull request.

**Why:** the Team needs new writing rules in effect without a pull request and a deploy. The rules are text and a few switches, so they fit a table with a history. The reference for an Edition ([ADR 0005](0005-playbook-in-repo.md)) is kept: a Material still remembers the Edition it was processed with.

**Revisions.** The table `playbook_standards` has one row per revision. A row holds the blocks, the packs, the switches and the stop words, who saved it and when. The revision number grows by one. The current revision is the largest. A row is never edited or deleted, and a pack is never removed from a later revision, because an old Edition may name it.

- A save names the revision it was made on (`baseRevision`). If it is not the current one, the API answers 409 and the Team reloads. A save that loses a race to another save gets the same answer, because the revision number is the primary key.
- A save with no changes makes no revision and returns the current one. Two saves mean the same when only the order of blocks or codes inside an agent's list differs.
- The API refuses: an empty text of an enabled block or pack; a text over 4000 characters; a pack code that is not two or three lowercase Latin letters, or that repeats; a missing pack of the reply language; a block given to an agent that cannot use it (the Tutor takes «База» and «Правка чужого текста», the Methodologist «Строгий регистр» and «База»); more than 200 stop words; a stop word over 60 characters. It cleans the stop words: it drops empty lines, lower-cases the words and removes repeats.
- Only the Team role uses the API (the `teamOnly` check on `/team/*`). A Learner gets 403.

**The seed.** When the table is empty, the first read writes revision 1 from `content/standards.json` and `content/standards/**`. These files stay in the repository as the seed and as the text of the built-in Edition. After revision 1 is written, a change of these files does not reach the database: the Team edits the standards on the page.

**The reply language.** The code of the reply language is the constant `REPLY_LANGUAGE` (`ru`) in `apps/api/src/scopes/playbook/playbook.ts`. «База» puts the `promptName` of this pack in place of `{reply_language}`. A save must keep this pack.

**The Edition.** An Edition is the built-in files with the files of the standards replaced by the current revision: `content/standards.json` (written in one canonical way by `canonicalStandardsConfig`) and one text file per block and per pack. The hash has the order and the separators of `scripts/gen-playbook.ts`: sha256 over the sorted paths and texts, each followed by a zero byte. So revision 1 gives the same hash as the built-in Edition (`PLAYBOOK_EDITION`), and a test checks it. The stop words of the revision replace the stop words of the Code Checks of the Edition.

- Processing fixes the current Edition when it starts (`fixCurrentEdition`). It stores the files and the Code Checks of that Edition in `playbook_edition` and works on it to the end. A save during the run does not change the run.
- A Material keeps its own Edition. An Edition read later gives the files it was saved with. An Edition stored before the standards existed has no `standards.json` and gives the old Russian rules; one stored before stop words existed has an empty list.
- Code that needs "the current Edition" without a Processing (the Textbook titles, the Chat fallback) uses `currentEdition`.

**Consequences:**

- The migration only adds a table, so it works with the old code, as [ADR 0009](0009-production-on-the-owners-mac.md) asks. A rollback to an older image leaves the table in place; the old code ignores it and uses the built-in Edition.
- A change of the standards files in a pull request now changes only the built-in Edition. It does not change the current revision after revision 1 exists. This is the price of editing without a pull request.
- The page of the team console and the Methodologist evaluation on revisions are separate tasks that build on this API.
