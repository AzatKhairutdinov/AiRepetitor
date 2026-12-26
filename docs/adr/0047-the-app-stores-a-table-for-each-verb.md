# The app stores a table for each verb

The record [0046](0046-verb-forms-come-from-references.md) names the sources of the verb forms. This record says how the app builds and keeps the tables ([task](https://127.0.0.1:19173/tasks/5d0ad49a-3794-400f-b3f6-e388336adf3e)). Spanish is the first language. A language with no prepared sources gets no table.

**Part of speech.** «Словарь» stores the part of speech of each word. A new word takes it from the lesson. A background job asks once for each saved word that has none, for all languages. A word that is not of the listed parts gets `other`. A word with no answer is asked again later.

**One record for a verb and a meaning.** The table `verb_form` holds one record for a language, a verb and a meaning. All Learners share it. A verb with one set of forms has one record with an empty meaning. A verb with more sets has one record for each meaning: the translation as «Словарь» compares it. A reader takes the record of the meaning, else the record with the empty meaning.

**Files of the sources.** `scripts/build-verbs.ts` writes 256 JSON files for a language, about 50 verbs each. It puts each verb in a file by a hash of the verb without «se», so `ponerse` is next to `poner`. It writes `built.txt` last. A ready table that is older than this time is built again. A job step reads one file.

**Rules.** The job applies them to the stored forms (`scopes/textbook/spanishTable.ts`):

- The perfect and the pluperfect are a form of «haber» and the participle. A person with no present and no imperfect form gets a dash.
- A verb with «se» that has no table of its own takes the forms of the verb without it. The pronoun goes before a form with a person. The gerund and the imperative come from the joined forms of the source.
- Sets with the same forms are one set.

**Ready or not.** A table is ready only when each form that exists is there. Else the record says what is missing, and it holds no forms. The Team sees it on the page «Глаголы без таблицы».

**When the job tries again.** A missing verb is due after each start of the app and a day after the last try. A request to the app starts the job, so there is no scheduled trigger. A file that cannot be read takes no ready table away.

**The frequent verbs.** A test builds the tables of the 500 most frequent Spanish verbs ([0046](0046-verb-forms-come-from-references.md)). One compressed data file next to the test holds the list and the sets of forms of these verbs. It also holds the credits of both, and the sets keep the licences of their sources. `scripts/build-verbs.ts --sample` writes the sets again.

**Considered options:**

- A record for each word of a Learner. Rejected: the same verb would get the same forms many times.
- A record for each verb only. Rejected: a verb such as `apostar` has other forms for another meaning.
- One large file of all verbs. Rejected: a job step on the free plan cannot read it.
- The sets of forms in D1. Rejected: the build command would need to write into the database of the app.

**Consequences:**

- The operator loads the files into each environment (`README.md`, «Verb forms»).
- The window of the table can read the saved record with no other work.
