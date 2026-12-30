import { useProfilesGetDictionary } from "@airepetitor/contract/react-query";
import { Banner } from "@/components/kit/banner.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useNotebook, useProfile } from "@/shared/profile.ts";
import { DownloadButton } from "../lifecycle/index.ts";
import { DictionaryView } from "./DictionaryView.tsx";

/** «Словарь» of one Profile: every word of the language, to read and to move between Topics. */
export function DictionaryScreen() {
  const { profile } = useProfile();
  const { data: res, isError, refetch } = useProfilesGetDictionary(profile.id);
  const notebook = useNotebook(profile);

  if ((isError && !res) || (res && res.status !== 200))
    return (
      <main className="flex w-full min-w-0 flex-col items-start gap-2">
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
      profileId={profile.id}
      dictionary={res.data}
      language={profile.language}
      languageName={profile.name}
      readOnly={profile.readOnly}
      download={<DownloadButton target={{ part: "dictionary", notebook }} />}
    />
  );
}
