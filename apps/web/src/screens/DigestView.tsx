import { useEffect, useState } from "react";
import type { Digest } from "../../../../libs/contract/src/client/api.schemas.ts";
import { ScriptToggle, useSerbianScript } from "../serbian/script.tsx";
import {
  Examples,
  Mistakes,
  RuleTable,
  StudyBlock,
  StudyMap,
  Words,
  blockDomId,
  hue,
} from "../study/parts.tsx";
import { TargetLanguageProvider } from "../study/target.tsx";

/**
 * The Digest of a Material, «Карта материала»: the map leads to the blocks, blocks fold,
 * words of «Слова» show their translation. `serbian` adds the Latin/Cyrillic switch.
 */
export function DigestView({ digest, serbian }: { digest: Digest; serbian: boolean }) {
  // Every block starts open; which ones the Learner folded is not kept.
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [goTo, setGoTo] = useState<string | null>(null);
  const [script, setScript] = useSerbianScript();

  const toggle = (id: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  // Scroll once the block chosen on the map is open again.
  useEffect(() => {
    if (!goTo) return;
    document.getElementById(blockDomId(goTo))?.scrollIntoView({ behavior: "smooth" });
    setGoTo(null);
  }, [goTo]);

  const select = (id: string) => {
    setClosed((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setGoTo(id);
  };

  // A branch and its block share a colour.
  const colorOf = new Map(digest.map.map((item, i) => [item.blockId, hue(i)]));

  return (
    <TargetLanguageProvider words={digest.words} cyrillic={serbian && script === "cyrillic"}>
      <article className="study" aria-label="Конспект">
        {serbian && (
          <div className="study-no-print">
            <ScriptToggle script={script} onChange={setScript} />
          </div>
        )}
        <h3>О чём материал</h3>
        <p>{digest.about}</p>

        <h3>Карта материала</h3>
        <StudyMap items={digest.map} onSelect={select} />

        {digest.blocks.map((block, i) => (
          <StudyBlock
            key={block.id}
            id={block.id}
            title={block.title}
            color={colorOf.get(block.id) ?? hue(i)}
            open={!closed.has(block.id)}
            onToggle={() => toggle(block.id)}
          >
            {block.rules.map((rule, r) => (
              <p key={r}>{rule}</p>
            ))}
            {block.table && <RuleTable table={block.table} />}
            <Examples examples={block.examples} />
          </StudyBlock>
        ))}

        {digest.mistakes.length > 0 && (
          <>
            <h3>Частые ошибки</h3>
            <Mistakes mistakes={digest.mistakes} />
          </>
        )}

        {digest.words.length > 0 && (
          <>
            <h3>Слова</h3>
            <Words words={digest.words} />
          </>
        )}
      </article>
    </TargetLanguageProvider>
  );
}
