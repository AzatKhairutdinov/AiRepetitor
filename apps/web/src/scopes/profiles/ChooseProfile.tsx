import { useProfilesListProfiles } from "@airepetitor/contract/react-query";
import { Link, Navigate } from "react-router";
import { SignOutButton } from "../auth/index.ts";
import { Button } from "@/components/ui/button.tsx";
import { Banner } from "@/components/kit/banner.tsx";
import { CentredPage } from "@/components/kit/centred-page.tsx";
import { Loading } from "@/components/kit/loading.tsx";

/** No Profiles → choose a language; one → straight into it; several → pick one. */
export function ChooseProfile() {
  const { data: res, isError } = useProfilesListProfiles();

  if (isError || (res && res.status !== 200))
    return (
      <CentredPage>
        <Banner tone="error">Не удалось загрузить профили. Обновите страницу.</Banner>
      </CentredPage>
    );
  if (!res)
    return (
      <CentredPage>
        <Loading />
      </CentredPage>
    );

  const profiles = res.data.items;
  if (profiles.length === 0) return <Navigate to="/languages" replace />;
  if (profiles.length === 1) return <Navigate to={`/profiles/${profiles[0]!.id}`} replace />;

  return (
    <CentredPage title="Выберите язык">
      <ul className="m-0 flex list-none flex-col items-start gap-2 p-0">
        {profiles.map((p) => (
          <li key={p.id}>
            <Button asChild variant="outline">
              <Link to={`/profiles/${p.id}`}>{p.name}</Link>
            </Button>
          </li>
        ))}
      </ul>
      <Button asChild variant="link" className="self-start">
        <Link to="/languages">Добавить язык</Link>
      </Button>
      <div className="self-start">
        <SignOutButton variant="link" />
      </div>
    </CentredPage>
  );
}
