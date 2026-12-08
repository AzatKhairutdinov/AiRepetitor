import type {
  DigestExample,
  DigestMapItem,
  DigestMistake,
  DigestTable,
  DigestWord,
} from "../../../../libs/contract/src/client/api.schemas.ts";
import { Target } from "./target.tsx";
import "./study.css";

/** Branch colours, in map order; a block takes the colour of its branch. */
const HUES = 7;
const hue = (i: number) => `var(--study-g${(i % HUES) + 1})`;

/** The colour of each block's branch; a block missing from the map gets the next free colour. */
export function branchColors(
  map: readonly DigestMapItem[],
  blockIds: readonly string[],
): Map<string, string> {
  const colors = new Map(map.map((item, i) => [item.blockId, hue(i)]));
  let next = map.length;
  for (const id of blockIds) if (!colors.has(id)) colors.set(id, hue(next++));
  return colors;
}

export const blockDomId = (blockId: string) => `study-${blockId}`;

/** The map: each branch leads to its block. */
export function StudyMap({
  items,
  colors,
  onSelect,
}: {
  items: readonly DigestMapItem[];
  colors: ReadonlyMap<string, string>;
  onSelect: (blockId: string) => void;
}) {
  return (
    <ul className="study-map">
      {items.map((item) => (
        <li key={item.blockId}>
          <a
            className="study-node"
            style={{ "--c": colors.get(item.blockId) } as React.CSSProperties}
            href={`#${blockDomId(item.blockId)}`}
            onClick={(e) => {
              e.preventDefault();
              onSelect(item.blockId);
            }}
          >
            {item.title}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** A block that folds under its heading; print always shows it open. */
export function StudyBlock({
  id,
  title,
  color,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  color: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const bodyId = `${blockDomId(id)}-body`;
  return (
    <section
      id={blockDomId(id)}
      className="study-block"
      style={{ "--c": color } as React.CSSProperties}
    >
      <h4>
        <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <span className="study-chevron" aria-hidden="true">
            ▸
          </span>
          {title}
        </button>
      </h4>
      <div id={bodyId} className="study-block-body" data-closed={!open || undefined}>
        {children}
      </div>
    </section>
  );
}

/** A table whose changing part of the stem is marked by colour and underline. */
export function RuleTable({ table }: { table: DigestTable }) {
  return (
    <table className="study-table">
      <thead>
        <tr>
          {table.columns.map((c, i) => (
            <th key={i}>{c}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, r) => (
          <tr key={r}>
            {row.map((cell, c) => (
              <td key={c}>
                {cell.segments.map((s, i) =>
                  s.changed ? (
                    <mark key={i} className="study-changed">
                      <Target text={s.text} />
                    </mark>
                  ) : (
                    <Target key={i} text={s.text} />
                  ),
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** «изучаемый язык → перевод». */
function Example({ example }: { example: DigestExample }) {
  return (
    <li className="study-example">
      <span className="study-target">
        <Target text={example.target} />
      </span>
      <span className="study-arrow" aria-hidden="true">
        →
      </span>
      <span className="study-translation">{example.translation}</span>
    </li>
  );
}

export function Examples({ examples }: { examples: readonly DigestExample[] }) {
  if (examples.length === 0) return null;
  return (
    <ul className="study-examples">
      {examples.map((e, i) => (
        <Example key={i} example={e} />
      ))}
    </ul>
  );
}

/** «как ошибаются → как правильно». */
export function Mistakes({ mistakes }: { mistakes: readonly DigestMistake[] }) {
  return (
    <ul className="study-mistakes">
      {mistakes.map((m, i) => (
        <li key={i}>
          <s className="study-wrong">
            <Target text={m.wrong} hints={false} />
          </s>{" "}
          →{" "}
          <span className="study-target">
            <Target text={m.right} />
          </span>
          {m.note && <span className="study-note"> — {m.note}</span>}
        </li>
      ))}
    </ul>
  );
}

export function Words({ words }: { words: readonly DigestWord[] }) {
  return (
    <dl className="study-words">
      {words.map((w, i) => (
        <div key={i}>
          <dt className="study-target">
            <Target text={w.word} hints={false} />
          </dt>
          <dd>
            {w.translation}
            {w.note && <span className="study-note"> — {w.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
