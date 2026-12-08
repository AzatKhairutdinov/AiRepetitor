import { Fragment, useEffect, useMemo, useState } from "react";
import type {
  DigestWord,
  Textbook,
  TextbookEntry,
} from "../../../../libs/contract/src/client/api.schemas.ts";
import { ScriptToggle, useSerbianScript } from "../serbian/script.tsx";
import {
  Examples,
  RuleTable,
  StudyBlock,
  StudyMap,
  blockDomId,
  branchColors,
} from "../study/parts.tsx";
import { TargetLanguageProvider } from "../study/target.tsx";

/**
 * Words with hints: the Entries of «Лексика по темам», each example a word or phrase with its
 * translation. A word that is not there gets no hint.
 */
function vocabulary(textbook: Textbook): DigestWord[] {
  return textbook.sections
    .filter((s) => s.key === "vocabulary")
    .flatMap((s) => s.topics.flatMap((t) => t.entries.flatMap((e) => e.examples)))
    .map((x) => ({ word: x.target, translation: x.translation }));
}

/**
 * The Textbook of a Profile, drawn like the Digest: the contents lead to the Topics, Entries fold,
 * «см. также» opens the Entry it names. `opened` lists the Entries open at first (all when absent);
 * it is read once, so give the view a new `key` when it changes.
 */
export function TextbookView({
  textbook,
  serbian,
  opened,
  label = "Учебник",
}: {
  textbook: Textbook;
  serbian: boolean;
  opened?: readonly string[];
  /** Heading of the page, printed too. */
  label?: string;
}) {
  const entryIds = useMemo(
    () => textbook.sections.flatMap((s) => s.topics.flatMap((t) => t.entries.map((e) => e.id))),
    [textbook],
  );
  // Which Entries start open: all, or the given ones. To open others later, remount with a key.
  const [closed, setClosed] = useState<ReadonlySet<string>>(
    () => new Set(opened ? entryIds.filter((id) => !opened.includes(id)) : []),
  );
  const [goTo, setGoTo] = useState<string | null>(null);
  const [script, setScript] = useSerbianScript();

  useEffect(() => {
    if (!goTo) return;
    document.getElementById(blockDomId(goTo))?.scrollIntoView({ behavior: "smooth" });
    setGoTo(null);
  }, [goTo]);

  const setOpen = (id: string, open: boolean) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (open) next.delete(id);
      else next.add(id);
      return next;
    });
  /** Goes to an Entry (opening it) or a Topic. */
  const select = (id: string) => {
    setOpen(id, true);
    setGoTo(id);
  };

  // A Topic and its Entries share a colour, as a branch and its block do in the Digest.
  const topics = textbook.sections.flatMap((s) => s.topics);
  const colors = branchColors(
    topics.map((t) => ({ title: t.title, blockId: t.id })),
    [],
  );
  const words = useMemo(() => vocabulary(textbook), [textbook]);

  return (
    <TargetLanguageProvider words={words} cyrillic={serbian && script === "cyrillic"}>
      <article className="study" aria-label={label}>
        {serbian && (
          <div className="study-no-print">
            <ScriptToggle script={script} onChange={setScript} />
          </div>
        )}
        <h2>{label}</h2>
        {textbook.sections.length === 0 ? (
          <p>Здесь появится всё, что вы прошли, после первого материала.</p>
        ) : (
          <>
            <h3>Оглавление</h3>
            {textbook.sections.map((section) => (
              <Fragment key={section.key}>
                <p className="study-toc-section">{section.title}</p>
                <StudyMap
                  items={section.topics.map((t) => ({ title: t.title, blockId: t.id }))}
                  colors={colors}
                  onSelect={select}
                />
              </Fragment>
            ))}
          </>
        )}

        {textbook.sections.map((section) => (
          <section key={section.key}>
            <h3>{section.title}</h3>
            {section.topics.map((topic) => (
              <section key={topic.id} id={blockDomId(topic.id)} className="study-topic">
                <h4 style={{ color: colors.get(topic.id) }}>{topic.title}</h4>
                {topic.entries.map((entry) => (
                  <Entry
                    key={entry.id}
                    entry={entry}
                    color={colors.get(topic.id)!}
                    open={!closed.has(entry.id)}
                    onToggle={() => setOpen(entry.id, closed.has(entry.id))}
                    onSelect={select}
                  />
                ))}
              </section>
            ))}
          </section>
        ))}
      </article>
    </TargetLanguageProvider>
  );
}

/** One Entry: the rule, its table and examples, its Angles under their headings, «см. также». */
function Entry({
  entry,
  color,
  open,
  onToggle,
  onSelect,
}: {
  entry: TextbookEntry;
  color: string;
  open: boolean;
  onToggle: () => void;
  onSelect: (id: string) => void;
}) {
  return (
    <StudyBlock id={entry.id} title={entry.title} color={color} open={open} onToggle={onToggle}>
      {entry.rule.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
      {entry.table && <RuleTable table={entry.table} />}
      <Examples examples={entry.examples} />
      {entry.angles.map((a, i) => (
        <div key={i} className="study-angle">
          <h5>{a.heading}</h5>
          <p>{a.text}</p>
        </div>
      ))}
      {entry.seeAlso.length > 0 && (
        <p className="study-see-also">
          См. также:{" "}
          {entry.seeAlso.map((s, i) => (
            <Fragment key={s.id}>
              {i > 0 && ", "}
              <a
                href={`#${blockDomId(s.id)}`}
                onClick={(e) => {
                  e.preventDefault();
                  onSelect(s.id);
                }}
              >
                {s.title}
              </a>
            </Fragment>
          ))}
        </p>
      )}
    </StudyBlock>
  );
}
