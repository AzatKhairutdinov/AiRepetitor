import { useProfilesGetTextbook } from "@airepetitor/contract/react-query";
import { Banner } from "@/components/kit/banner.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { useProfile } from "./ProfileLayout.tsx";
import { TextbookView } from "./TextbookView.tsx";

/** The «Учебник» tab of the Profile: every Entry open. */
export function TextbookScreen() {
  const { profile } = useProfile();
  const { data: res, isError } = useProfilesGetTextbook(profile.id);

  if (isError || (res && res.status !== 200))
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
      <TextbookView textbook={res.data} serbian={profile.language === "sr"} />
    </main>
  );
}
