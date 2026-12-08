import type { Digest } from "../../../../libs/contract/src/client/api.schemas.ts";

/** The Digest of a Material, plain: headings, paragraphs, tables and lists, no interaction. */
export function DigestView({ digest }: { digest: Digest }) {
  return (
    <article aria-label="Конспект">
      <h3>О чём материал</h3>
      <p>{digest.about}</p>

      <h3>Карта материала</h3>
      <ul>
        {digest.map.map((item) => (
          <li key={item.blockId}>
            <a href={`#digest-${item.blockId}`}>{item.title}</a>
          </li>
        ))}
      </ul>

      {digest.blocks.map((block) => (
        <section key={block.id} id={`digest-${block.id}`}>
          <h4>{block.title}</h4>
          {block.rules.map((rule, i) => (
            <p key={i}>{rule}</p>
          ))}
          {block.table && (
            <table>
              <thead>
                <tr>
                  {block.table.columns.map((c, i) => (
                    <th key={i}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.table.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) => (
                      <td key={c}>
                        {cell.segments.map((s, i) =>
                          s.changed ? (
                            <strong key={i}>{s.text}</strong>
                          ) : (
                            <span key={i}>{s.text}</span>
                          ),
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {block.examples.length > 0 && (
            <ul>
              {block.examples.map((e, i) => (
                <li key={i}>
                  <i>{e.target}</i> — {e.translation}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}

      {digest.mistakes.length > 0 && (
        <>
          <h3>Частые ошибки</h3>
          <ul>
            {digest.mistakes.map((m, i) => (
              <li key={i}>
                <s>{m.wrong}</s> → <i>{m.right}</i>
                {m.note && <> — {m.note}</>}
              </li>
            ))}
          </ul>
        </>
      )}

      {digest.words.length > 0 && (
        <>
          <h3>Слова</h3>
          <ul>
            {digest.words.map((w, i) => (
              <li key={i}>
                <i>{w.word}</i> — {w.translation}
                {w.note && <> ({w.note})</>}
              </li>
            ))}
          </ul>
        </>
      )}
    </article>
  );
}
