import { profilesGetTextbook } from "@airepetitor/contract/client";
import { useEffect, useState } from "react";
import type { Textbook, TextbookEntry } from "../../../../libs/contract/src/client/api.schemas.ts";
import { Examples, RuleTable } from "../study/parts.tsx";
import { useProfile } from "./ProfileLayout.tsx";

const entryDomId = (id: string) => `entry-${id}`;

/** One Entry: the rule, its table and examples, «см. также», then its Angles. */
function Entry({ entry }: { entry: TextbookEntry }) {
  return (
    <section id={entryDomId(entry.id)} style={{ marginBottom: "1.25rem" }}>
      <h5 style={{ fontSize: "1rem", margin: "0 0 0.4rem" }}>{entry.title}</h5>
      {entry.rule.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
      {entry.table && <RuleTable table={entry.table} />}
      <Examples examples={entry.examples} />
      {entry.angles.map((a, i) => (
        <div key={i}>
          <h6 style={{ fontSize: "0.95rem", margin: "0.5rem 0 0.2rem" }}>{a.heading}</h6>
          <p>{a.text}</p>
        </div>
      ))}
      {entry.seeAlso.length > 0 && (
        <p>
          См. также:{" "}
          {entry.seeAlso.map((s, i) => (
            <span key={s.id}>
              {i > 0 && ", "}
              <a href={`#${entryDomId(s.id)}`}>{s.title}</a>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

/** The Profile's Textbook, plainly: Sections, Topics, Entries with their Angles. */
export function TextbookScreen() {
  const { profile } = useProfile();
  const [textbook, setTextbook] = useState<Textbook | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setTextbook(null);
    setFailed(false);
    profilesGetTextbook(profile.id)
      .then((res) => (res.status === 200 ? setTextbook(res.data) : setFailed(true)))
      .catch(() => setFailed(true));
  }, [profile.id]);

  if (failed) return <main role="alert">Не удалось открыть Учебник. Обновите страницу.</main>;
  if (!textbook) return <main>Загрузка…</main>;

  return (
    <main className="study" style={{ flex: "1 1 20rem", minWidth: 0 }}>
      <h2>Учебник</h2>
      {textbook.sections.length === 0 && (
        <p>Здесь появится всё, что вы прошли, после первого материала.</p>
      )}
      {textbook.sections.map((section) => (
        <section key={section.key}>
          <h3>{section.title}</h3>
          {section.topics.map((topic) => (
            <section key={topic.id}>
              <h4>{topic.title}</h4>
              {topic.entries.map((entry) => (
                <Entry key={entry.id} entry={entry} />
              ))}
            </section>
          ))}
        </section>
      ))}
    </main>
  );
}
