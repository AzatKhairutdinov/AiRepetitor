import {
  getProfilesGetTextbookQueryKey,
  useProfilesCheckRule,
  useProfilesGetDictionary,
  useProfilesGetTextbook,
  useProfilesTakeBackRuleFix,
} from "@airepetitor/contract/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { Banner } from "@/components/kit/banner.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { useProfile } from "@/shared/profile.ts";
import { type RuleChecks, TextbookView } from "./TextbookView.tsx";

/**
 * «Здесь ошибка» and «Вернуть, как было» of a Profile. After each, also after a lost answer, the
 * textbook is read again: the rule may be fixed.
 */
function useRuleChecks(profileId: string): RuleChecks {
  const queryClient = useQueryClient();
  const reread = () =>
    queryClient.invalidateQueries({ queryKey: getProfilesGetTextbookQueryKey(profileId) });
  // No retry: each check that starts counts towards the limit of a day.
  const start = useProfilesCheckRule({ mutation: { retry: false, networkMode: "always" } });
  const undo = useProfilesTakeBackRuleFix({ mutation: { retry: 2, networkMode: "always" } });
  return {
    check: async (entryId, note) => {
      try {
        const res = await start.mutateAsync({ profileId, data: { entryId, note } });
        if (res.status !== 200) throw new Error(`The check was refused: ${res.status}`);
        return res.data;
      } finally {
        await reread();
      }
    },
    takeBack: async (checkId) => {
      try {
        const res = await undo.mutateAsync({ profileId, checkId });
        if (res.status !== 200) throw new Error(`The take-back was refused: ${res.status}`);
        return res.data;
      } finally {
        await reread();
      }
    },
  };
}

/** The «Учебник» screens of the Profile: the whole textbook, or the Topic the address names. */
export function TextbookScreen() {
  const { profile } = useProfile();
  const { topicId } = useParams();
  const { data: res, isError } = useProfilesGetTextbook(profile.id);
  // Only for the hints: without it the textbook still opens.
  const { data: dictionary } = useProfilesGetDictionary(profile.id);
  const checks = useRuleChecks(profile.id);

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
      <TextbookView
        textbook={res.data}
        dictionary={dictionary?.status === 200 ? dictionary.data : undefined}
        serbian={profile.language === "sr"}
        profileId={profile.id}
        topicId={topicId}
        checks={checks}
      />
    </main>
  );
}
