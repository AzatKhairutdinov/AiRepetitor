import { useProfilesListProfiles } from "@airepetitor/contract/react-query";
import { Navigate } from "react-router";
import { Banner } from "@/components/kit/banner.tsx";
import { CentredPage } from "@/components/kit/centred-page.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { useStartProfileId } from "@/shared/lastOpened.ts";

/**
 * The first page: into the language this device opens with, or to the first choice of a language.
 * A Tutor with no own notebook goes to the cabinet.
 */
export function ChooseProfile() {
  const { data: res, isError } = useProfilesListProfiles();
  const list = res?.status === 200 ? res.data : undefined;
  const notebooks = [...(list?.items ?? []), ...(list?.classes ?? [])];
  const startId = useStartProfileId(notebooks);

  if (isError || (res && res.status !== 200))
    return (
      <CentredPage>
        <Banner tone="error">Не удалось загрузить профили. Обновите страницу.</Banner>
      </CentredPage>
    );
  if (list?.tutor && list.items.length === 0) return <Navigate to="/tutor" replace />;
  if (res && notebooks.length === 0) return <Navigate to="/languages" replace />;
  if (startId === undefined)
    return (
      <CentredPage>
        <Loading />
      </CentredPage>
    );
  return <Navigate to={`/profiles/${startId}`} replace />;
}
