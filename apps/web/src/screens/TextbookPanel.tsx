import { materialsGetTextbookEntries, profilesGetTextbook } from "@airepetitor/contract/client";
import { useEffect, useRef, useState } from "react";
import type { Textbook } from "../../../../libs/contract/src/client/api.schemas.ts";
import { TextbookView } from "./TextbookView.tsx";

/**
 * The Textbook beside the Digest on the Material card, with the Entries this Material touched
 * open. A narrow column on a wide screen; on a phone a button opens it as a screen of its own.
 * Never printed: the card prints its Digest.
 */
export function TextbookPanel({
  profileId,
  materialId,
  serbian,
  version,
}: {
  profileId: string;
  materialId: string;
  serbian: boolean;
  /** Changes when the Textbook may have changed for this Material. */
  version: string;
}) {
  const [data, setData] = useState<{ textbook: Textbook; touched: string[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  // On a phone the panel is a screen of its own: focus goes in, Escape closes it, the page
  // under it does not scroll, and focus comes back to «Учебник» when it closes.
  useEffect(() => {
    if (!shown) return;
    closeButton.current?.focus();
    const close = (e: KeyboardEvent) => e.key === "Escape" && setShown(false);
    document.addEventListener("keydown", close);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const opener = openButton.current;
    return () => {
      document.removeEventListener("keydown", close);
      document.body.style.overflow = overflow;
      opener?.focus();
    };
  }, [shown]);

  useEffect(() => {
    let stopped = false;
    setFailed(false);
    Promise.all([profilesGetTextbook(profileId), materialsGetTextbookEntries(materialId)])
      .then(([tb, entries]) => {
        if (stopped) return;
        if (tb.status !== 200 || entries.status !== 200) return setFailed(true);
        setData({ textbook: tb.data, touched: entries.data.items });
      })
      .catch(() => !stopped && setFailed(true));
    return () => {
      stopped = true;
    };
  }, [profileId, materialId, version]);

  return (
    <>
      <p className="textbook-panel-open study-no-print">
        <button ref={openButton} type="button" onClick={() => setShown(true)}>
          Учебник
        </button>
      </p>
      <aside
        className="textbook-panel study-no-print"
        data-shown={shown || undefined}
        aria-label="Учебник рядом с конспектом"
        {...(shown ? { role: "dialog", "aria-modal": true } : {})}
      >
        <p className="textbook-panel-close">
          <button ref={closeButton} type="button" onClick={() => setShown(false)}>
            ← К материалу
          </button>
        </p>
        {failed && <p role="alert">Не удалось открыть Учебник.</p>}
        {!failed && !data && <p>Загрузка…</p>}
        {data && (
          <TextbookView
            // Which Entries start open is read once: a new Textbook or new touched ids remount it.
            key={`${data.touched.join(",")}|${entryIds(data.textbook).join(",")}`}
            textbook={data.textbook}
            serbian={serbian}
            opened={data.touched}
          />
        )}
      </aside>
    </>
  );
}

const entryIds = (textbook: Textbook) =>
  textbook.sections.flatMap((s) => s.topics.flatMap((t) => t.entries.map((e) => e.id)));
