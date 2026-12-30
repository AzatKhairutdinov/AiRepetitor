import { useGetOnboarding, useProfilesListProfiles } from "@airepetitor/contract/react-query";
import { type ReactNode, useState } from "react";
import { Banner } from "@/components/kit/banner.tsx";
import { CentredPage } from "@/components/kit/centred-page.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import type { Onboarding } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Entry } from "./Entry.tsx";

/**
 * Shows the entry steps in place of a page: to an account whose saved step is not finished, and to one
 * with no saved step and no language. Any other account gets the page, and so do a Tutor and a class
 * learner, who have their place already.
 */
export function EntryGate({ children }: { children: ReactNode }) {
  const record = useGetOnboarding();
  const profiles = useProfilesListProfiles();
  // Once the steps show, they stay until the page is left: the last one saves «finished» while the
  // lesson it opens still loads.
  const [entry, setEntry] = useState<{ saved: Onboarding | null }>();

  const saved = record.data?.status === 200 ? record.data.data : null;
  const list = profiles.data?.status === 200 ? profiles.data.data : undefined;
  const languages = list?.items.length;
  const placed = list !== undefined && (list.tutor || list.classes.length > 0);
  const unfinished = saved !== null && saved.step !== "finished";
  // A new account has neither a saved step (404) nor a language.
  const unstarted = record.data?.status === 404 && languages === 0;
  if (!entry && !profiles.isPending && !placed && (unfinished || unstarted)) setEntry({ saved });
  if (entry) return <Entry saved={entry.saved} />;

  if (record.isPending || (profiles.isPending && (!saved || unfinished)))
    return (
      <CentredPage>
        <Loading />
      </CentredPage>
    );
  // With a saved step or a language the page shows, also when the record did not come. A page whose
  // languages did not come says so itself.
  if (saved || placed || languages !== 0) return children;
  return (
    <CentredPage>
      <Banner tone="error">Не удалось узнать, с чего начать: нет связи с сервером.</Banner>
      <Button type="button" onClick={() => void record.refetch()}>
        Повторить
      </Button>
    </CentredPage>
  );
}
