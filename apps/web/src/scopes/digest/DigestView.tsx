import { useEffect, useState } from "react";
import type { Digest } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { ScriptToggle, useSerbianScript } from "@/shared/serbian/script.tsx";
import { Text } from "@/components/ui/text.tsx";
import {
  Examples,
  Mistakes,
  Paragraph,
  RuleTable,
  StudyArticle,
  StudyBlock,
  StudyHeading,
  StudyMap,
  Words,
  blockDomId,
  branchColors,
} from "@/shared/study/parts.tsx";
import { TargetLanguageProvider } from "@/shared/study/target.tsx";

/**
 * The Digest of a Material, «Карта материала»: the map leads to the blocks, blocks fold,
 * words of «Слова» show their translation. `serbian` adds the Latin/Cyrillic switch.
 */
export function DigestView({
  digest,
  title,
  serbian,
}: {
  digest: Digest;
  /** The Material's name, printed above the Digest. */
  title: string;
  serbian: boolean;
}) {
  // Every block starts open; which ones the Learner folded is not kept.
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [goTo, setGoTo] = useState<string | null>(null);
  const [script, setScript] = useSerbianScript();

  const setOpen = (id: string, open: boolean) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (open) next.delete(id);
      else next.add(id);
      return next;
    });

  // Scroll once the block chosen on the map is open again.
  useEffect(() => {
    if (!goTo) return;
    document.getElementById(blockDomId(goTo))?.scrollIntoView({ behavior: "smooth" });
    setGoTo(null);
  }, [goTo]);

  const select = (id: string) => {
    setOpen(id, true);
    setGoTo(id);
  };

  // A branch and its block share a colour.
  const colors = branchColors(
    digest.map,
    digest.blocks.map((b) => b.id),
  );

  return (
    <TargetLanguageProvider words={digest.words} cyrillic={serbian && script === "cyrillic"}>
      <StudyArticle aria-label="Конспект">
        {serbian && (
          <div className="print:hidden">
            <ScriptToggle script={script} onChange={setScript} />
          </div>
        )}
        {/* The Material's name, shown only on paper. */}
        <Text
          as="h2"
          variant="title"
          className="hidden print:mb-[0.4em] print:block print:text-[15pt]"
        >
          {title}
        </Text>
        <StudyHeading>О чём материал</StudyHeading>
        <Paragraph>{digest.about}</Paragraph>

        <StudyHeading>Карта материала</StudyHeading>
        <StudyMap items={digest.map} colors={colors} onSelect={select} />

        {digest.blocks.map((block) => (
          <StudyBlock
            key={block.id}
            id={block.id}
            title={block.title}
            color={colors.get(block.id)!}
            open={!closed.has(block.id)}
            onToggle={() => setOpen(block.id, closed.has(block.id))}
          >
            {block.rules.map((rule, r) => (
              <Paragraph key={r}>{rule}</Paragraph>
            ))}
            {block.table && <RuleTable table={block.table} />}
            <Examples examples={block.examples} />
          </StudyBlock>
        ))}

        {digest.mistakes.length > 0 && (
          <>
            <StudyHeading>Частые ошибки</StudyHeading>
            <Mistakes mistakes={digest.mistakes} />
          </>
        )}

        {digest.words.length > 0 && (
          <>
            <StudyHeading>Слова</StudyHeading>
            <Words words={digest.words} />
          </>
        )}
      </StudyArticle>
    </TargetLanguageProvider>
  );
}
