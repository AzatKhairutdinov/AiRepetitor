import {
  getMaterialsGetDigestQueryOptions,
  getProfileMaterialsListMaterialsQueryOptions,
  getProfilesGetDictionaryQueryOptions,
  getProfilesGetTextbookQueryOptions,
} from "@airepetitor/contract/react-query";
import { useQueries } from "@tanstack/react-query";
import { useState } from "react";
import { Banner } from "@/components/kit/banner.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { useSerbianScript } from "@/shared/serbian/script.tsx";
import type { LanguageCode } from "../../../../../libs/contract/src/client/api.schemas.ts";
import type { Choice, Notebook } from "./sheets.ts";

/**
 * What a «Скачать» button downloads: «Словарь», «Учебник» or one lesson of a notebook, or a whole
 * notebook. With more than one notebook that can give a file, the person picks one.
 */
type Target =
  | Exclude<Choice, { part: "notebook" }>
  | { part: "notebook"; notebooks: readonly Notebook[] };

/** The languages whose signs the font of the files does not have. */
const NO_FILE = new Set<LanguageCode>(["zh", "ja", "ko"]);

// The button reads what the pages read, to know whether there is something to download. The file
// itself is read anew at the press.
const KEPT = { query: { staleTime: Infinity } };

/**
 * The notebooks of the target that have something to download; undefined while this is read. A read
 * that failed counts as something: the press then says what is wrong.
 */
function useFilled(target: Target): Notebook[] | undefined {
  const notebooks = (target.part === "notebook" ? target.notebooks : [target.notebook]).filter(
    (n) => !NO_FILE.has(n.language),
  );
  const of = (part: Choice["part"]) =>
    target.part === part || target.part === "notebook" ? notebooks : [];
  const dictionaries = useQueries({
    queries: of("dictionary").map((n) => getProfilesGetDictionaryQueryOptions(n.id, KEPT)),
  });
  const textbooks = useQueries({
    queries: of("textbook").map((n) => getProfilesGetTextbookQueryOptions(n.id, KEPT)),
  });
  const lists = useQueries({
    queries: (target.part === "notebook" ? notebooks : []).map((n) =>
      getProfileMaterialsListMaterialsQueryOptions(n.id, KEPT),
    ),
  });
  const digests = useQueries({
    queries: (target.part === "lesson" && notebooks.length > 0 ? [target.materialId] : []).map(
      (id) => getMaterialsGetDigestQueryOptions(id, KEPT),
    ),
  });
  if ([...dictionaries, ...textbooks, ...lists, ...digests].some((r) => r.isPending))
    return undefined;
  return notebooks.filter((_, i) => {
    const dictionary = dictionaries[i];
    const textbook = textbooks[i];
    const list = lists[i];
    const digest = digests[i];
    return (
      dictionary?.isError ||
      textbook?.isError ||
      list?.isError ||
      digest?.isError ||
      (dictionary?.data?.status === 200 &&
        dictionary.data.data.topics.some((t) => t.words.length > 0)) ||
      (textbook?.data?.status === 200 &&
        textbook.data.data.sections.some((s) => s.topics.length > 0)) ||
      (list?.data?.status === 200 &&
        list.data.data.items.some((m) => m.status === "digestReady")) ||
      digest?.data?.status === 200
    );
  });
}

function Download({ target }: { target: Target }) {
  const notebooks = useFilled(target);
  const [script] = useSerbianScript();
  const [state, setState] = useState<"ready" | "busy" | "failed">("ready");
  const [asking, setAsking] = useState(false);
  // The notebook of the last press: «Повторить» makes its file again.
  const [chosen, setChosen] = useState<Notebook>();
  if (!notebooks?.length) return null;

  const make = async (notebook: Notebook) => {
    setAsking(false);
    setChosen(notebook);
    setState("busy");
    try {
      // The code that makes a file, and its library, load at the first press.
      const [{ makeSheet }, { makeFile }] = await Promise.all([
        import("./sheets.ts"),
        import("./make.ts"),
      ]);
      const choice: Choice =
        target.part === "lesson" ? { ...target, notebook } : { part: target.part, notebook };
      await makeFile(await makeSheet(choice, script === "cyrillic"));
      setState("ready");
    } catch {
      setState("failed");
    }
  };

  const label = target.part === "notebook" ? "Скачать всё" : "Скачать";

  const press = () => {
    if (state === "busy") return;
    if (state === "failed" && chosen) void make(chosen);
    else if (notebooks.length > 1) setAsking(true);
    else void make(notebooks[0]!);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      {state === "failed" && <Banner tone="error">Не удалось подготовить файл.</Banner>}
      {/* A button that is busy stays in reach of the keyboard, so the focus does not get lost. */}
      <Button type="button" variant="outline" aria-disabled={state === "busy"} onClick={press}>
        {state === "busy" ? "Готовим файл…" : state === "failed" ? "Повторить" : label}
      </Button>
      <span role="status" className="sr-only">
        {state === "busy" && "Готовим файл…"}
      </span>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent closeLabel="Закрыть" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>Какую тетрадь скачать?</DialogTitle>
          </DialogHeader>
          {notebooks.map((n) => (
            <Button
              key={n.id}
              type="button"
              variant="outline"
              size="choice"
              onClick={() => make(n)}
            >
              {n.name}
            </Button>
          ))}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * The quiet button that gives a PDF file: «Скачать всё» for a whole notebook, «Скачать» for a part
 * of one. It hides when there is nothing to download.
 */
export function DownloadButton({ target }: { target: Target }) {
  // Another notebook or lesson in the same place starts anew: a failure belongs to what was pressed.
  const of =
    target.part === "notebook"
      ? target.part
      : `${target.notebook.id} ${target.part === "lesson" ? target.materialId : target.part}`;
  return <Download key={of} target={target} />;
}
