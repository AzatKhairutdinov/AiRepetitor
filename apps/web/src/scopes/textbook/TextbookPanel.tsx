import {
  getMaterialsGetTextbookEntriesQueryKey,
  getProfilesGetTextbookQueryKey,
  useMaterialsGetTextbookEntries,
  useProfilesGetTextbook,
} from "@airepetitor/contract/react-query";
import { keepPreviousData } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Textbook } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Button } from "@/components/ui/button.tsx";
import { Banner } from "@/components/kit/banner.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { cn } from "@/lib/utils.ts";
import { TextbookView } from "./TextbookView.tsx";

/**
 * The Textbook beside the Digest on the Material card, with the Entries this Material touched
 * open. A narrow column on a wide screen; on a phone a button opens it as a screen of its own,
 * above the top menu. Never printed: the card prints its Digest.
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
  // The version is part of the keys: a new one reads both again, and the old Textbook stays on
  // screen until the new one is there.
  const reread = { placeholderData: keepPreviousData };
  const tb = useProfilesGetTextbook(profileId, {
    query: { ...reread, queryKey: [...getProfilesGetTextbookQueryKey(profileId), version] },
  });
  const entries = useMaterialsGetTextbookEntries(materialId, {
    query: {
      ...reread,
      queryKey: [...getMaterialsGetTextbookEntriesQueryKey(materialId), version],
    },
  });
  const failed =
    tb.isError ||
    entries.isError ||
    (tb.data !== undefined && tb.data.status !== 200) ||
    (entries.data !== undefined && entries.data.status !== 200);
  const data =
    tb.data?.status === 200 && entries.data?.status === 200
      ? { textbook: tb.data.data, touched: entries.data.data.items }
      : null;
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

  return (
    <>
      {/* On paper the card prints its Digest only, so the Textbook never prints. The phone width
          also matches an A4 page, hence the important marks. */}
      <p className="my-4 hidden print:hidden! [@media(max-width:52rem)]:block">
        <Button ref={openButton} type="button" variant="outline" onClick={() => setShown(true)}>
          Учебник
        </Button>
      </p>
      <aside
        className={cn(
          "group min-w-0 flex-[0_1_22rem] self-start sticky top-24 box-border max-h-screen pb-24 overflow-auto border-l border-border pl-4 print:hidden!",
          // A phone: the panel is a screen of its own behind a button.
          shown
            ? "[@media(max-width:52rem)]:fixed [@media(max-width:52rem)]:inset-0 [@media(max-width:52rem)]:z-50 [@media(max-width:52rem)]:max-h-none [@media(max-width:52rem)]:border-0 [@media(max-width:52rem)]:bg-background [@media(max-width:52rem)]:p-4"
            : "[@media(max-width:52rem)]:hidden",
        )}
        data-shown={shown || undefined}
        aria-label="Учебник рядом с конспектом"
        {...(shown ? { role: "dialog", "aria-modal": true } : {})}
      >
        <p className="my-4 hidden [@media(max-width:52rem)]:group-data-[shown]:block">
          <Button ref={closeButton} type="button" variant="outline" onClick={() => setShown(false)}>
            ← К материалу
          </Button>
        </p>
        {failed && <Banner tone="error">Не удалось открыть Учебник.</Banner>}
        {!failed && !data && <Loading />}
        {data && (
          <TextbookView
            // Which Entries start open is read once: a new Textbook or new touched ids remount it.
            key={`${data.touched.join(",")}|${entryIds(data.textbook).join(",")}`}
            textbook={data.textbook}
            serbian={serbian}
            opened={data.touched}
            compact
          />
        )}
      </aside>
    </>
  );
}

const entryIds = (textbook: Textbook) =>
  textbook.sections.flatMap((s) => s.topics.flatMap((t) => t.entries.map((e) => e.id)));
