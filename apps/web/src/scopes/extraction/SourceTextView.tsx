import { useGetSourceText } from "@airepetitor/contract/react-query";
import { secondsOf } from "@airepetitor/formats/source-labels";
import { useEffect } from "react";
import Markdown from "react-markdown";
import { useLocation, useParams } from "react-router";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { ScriptToggle, rehypeCyrillic, useSerbianScript } from "@/shared/serbian/script.tsx";
import { useProfile } from "@/shared/profile.ts";

/** A transcript line starts with its time: `[00:12:34] …`. */
const TIMED_LINE = /^\[(\d{2}:\d{2}:\d{2})\]/;

/** The latest transcript line that starts at or before `#t=hh:mm:ss`, or null. */
function lineAt(markdown: string, hash: string): string | null {
  const wanted = /^#t=(\d{2}:\d{2}:\d{2})$/.exec(hash)?.[1];
  if (!wanted) return null;
  let found: string | null = null;
  for (const line of markdown.split("\n")) {
    const at = TIMED_LINE.exec(line)?.[1];
    if (at && secondsOf(at) <= secondsOf(wanted)) found = at;
  }
  return found ?? markdown.match(TIMED_LINE)?.[1] ?? null;
}

/** The text taken from one file, where Digest references lead; `#t=` scrolls to a moment of a recording. */
export function SourceTextView() {
  const { sourceId = "" } = useParams();
  const { hash } = useLocation();
  const { data: res, isError } = useGetSourceText(sourceId);
  const text = res?.status === 200 ? res.data : null;
  const { profile } = useProfile();
  const serbian = profile.language === "sr";
  const [script, setScript] = useSerbianScript();
  const plugins = serbian && script === "cyrillic" ? [rehypeCyrillic] : [];
  const active = text ? lineAt(text.markdown, hash) : null;

  useEffect(() => {
    if (active)
      document.querySelector(`[data-time="${active}"]`)?.scrollIntoView({ block: "center" });
  }, [active]);

  if (isError || (res && res.status !== 200))
    return (
      <main>
        <EmptyState title="Текст файла не найден." />
      </main>
    );
  if (!text)
    return (
      <main>
        <Loading />
      </main>
    );

  return (
    <main className="max-w-[48rem] flex-1">
      {serbian && <ScriptToggle script={script} onChange={setScript} />}
      <Text as="h2" variant="title" className="my-5">
        {text.fileName}
      </Text>
      <Markdown
        rehypePlugins={plugins}
        components={{
          p: ({ node, children }) => {
            const first = node?.children[0];
            const at = first?.type === "text" ? TIMED_LINE.exec(first.value)?.[1] : undefined;
            return (
              // The marked line takes the colours the browser gives to marked text.
              <p
                data-time={at}
                className={cn(
                  "my-4 text-foreground",
                  at && at === active && "bg-[color:Mark] text-[color:MarkText]",
                )}
              >
                {children}
              </p>
            );
          },
        }}
      >
        {text.markdown}
      </Markdown>
    </main>
  );
}
