import {
  getProfilesGetTextbookQueryKey,
  useProfilesGetDictionary,
  useProfilesGetTextbook,
} from "@airepetitor/contract/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { Banner } from "@/components/kit/banner.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Pen } from "@/components/kit/pen.tsx";
import { useProfile } from "@/shared/profile.ts";
import { useRuleChecks } from "@/shared/ruleChecks.ts";
import { TextbookView } from "./TextbookView.tsx";

/** The «Учебник» screens of the Profile: the whole textbook, or the Topic the address names. */
export function TextbookScreen() {
  const { profile } = useProfile();
  const { topicId } = useParams();
  const queryClient = useQueryClient();
  const { data: res, isError } = useProfilesGetTextbook(profile.id);
  // Only for the hints: without it the textbook still opens.
  const { data: dictionary } = useProfilesGetDictionary(profile.id);
  const checks = useRuleChecks(
    profile.id,
    (entryId) => ({ entryId }),
    () => queryClient.invalidateQueries({ queryKey: getProfilesGetTextbookQueryKey(profile.id) }),
  );

  // A later read that fails (the menu reads the textbook too) leaves the screen on what it has.
  if ((isError && !res) || (res && res.status !== 200))
    return (
      <main>
        <Banner tone="error">Не удалось открыть Учебник. Обновите страницу.</Banner>
      </main>
    );
  if (!res)
    return (
      <main>
        <Loading />
      </main>
    );

  return (
    <main className="min-w-0 flex-[1_1_20rem] print:block">
      {/* A notebook of its own for each Profile. A link to a Topic keeps the drawing. */}
      <Pen key={profile.id}>
        <TextbookView
          textbook={res.data}
          dictionary={dictionary?.status === 200 ? dictionary.data : undefined}
          serbian={profile.language === "sr"}
          profileId={profile.id}
          topicId={topicId}
          checks={checks}
        />
      </Pen>
    </main>
  );
}
