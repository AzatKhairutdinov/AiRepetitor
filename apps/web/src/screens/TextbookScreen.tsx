import { useProfilesGetTextbook } from "@airepetitor/contract/react-query";
import { useProfile } from "./ProfileLayout.tsx";
import { TextbookView } from "./TextbookView.tsx";

/** The «Учебник» tab of the Profile: every Entry open. */
export function TextbookScreen() {
  const { profile } = useProfile();
  const { data: res, isError } = useProfilesGetTextbook(profile.id);

  if (isError || (res && res.status !== 200))
    return <main role="alert">Не удалось открыть Учебник. Обновите страницу.</main>;
  if (!res) return <main>Загрузка…</main>;

  return (
    <main style={{ flex: "1 1 20rem", minWidth: 0 }}>
      <TextbookView textbook={res.data} serbian={profile.language === "sr"} />
    </main>
  );
}
