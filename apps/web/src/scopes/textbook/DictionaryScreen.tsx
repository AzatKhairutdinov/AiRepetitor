import { useProfilesGetDictionary } from "@airepetitor/contract/react-query";
import { useEffect } from "react";
import { useNavigationType } from "react-router";
import { Banner } from "@/components/kit/banner.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useProfile } from "@/shared/profile.ts";
import { DictionaryView } from "./DictionaryView.tsx";

/** «Словарь» of one Profile: every word of the language, to read. */
export function DictionaryScreen() {
  const { profile } = useProfile();
  const { data: res, isError, refetch } = useProfilesGetDictionary(profile.id);
  const navigationType = useNavigationType();

  // «Слова урока в словаре» is far down a lesson: the new page starts at its top. «Назад» keeps the place.
  useEffect(() => {
    if (navigationType !== "POP") window.scrollTo(0, 0);
  }, [navigationType]);

  if ((isError && !res) || (res && res.status !== 200))
    return (
      <main className="flex w-full min-w-0 flex-col items-start gap-3">
        <Banner tone="error">Не удалось открыть Словарь.</Banner>
        <Button type="button" onClick={() => void refetch()}>
          Повторить
        </Button>
      </main>
    );
  if (!res)
    return (
      <main>
        <Loading />
      </main>
    );
  return (
    <DictionaryView
      // Each language has its own search, Topic and chosen word.
      key={profile.id}
      dictionary={res.data}
      language={profile.language}
    />
  );
}
