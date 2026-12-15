import {
  useProfileMaterialsListMaterials,
  useProfilesGetProfile,
  useTeamListFlows,
} from "@airepetitor/contract/react-query";
import { useCallback, useState } from "react";
import { Link, NavLink, Outlet, useNavigate, useOutletContext, useParams } from "react-router";
import type { MaterialSummary, Profile } from "../../../../libs/contract/src/client/api.schemas.ts";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Section } from "@/components/kit/section.tsx";
import { materialTitle } from "../labels.ts";
import { UploadDialog } from "./UploadDialog.tsx";

interface ProfileContext {
  profile: Profile;
  materials: MaterialSummary[];
  openUpload: () => void;
  /** Re-reads the menu lists, e.g. when a Material finished Processing. */
  reload: () => void;
}

export const useProfile = () => useOutletContext<ProfileContext>();

/** Profile menu on the left (Учебник, Материалы), the screen in the middle. */
export function ProfileLayout() {
  const { profileId = "" } = useParams();
  const navigate = useNavigate();
  const [uploading, setUploading] = useState(false);

  // The Team menu item shows only when the Team endpoint lets this account in.
  const team = useTeamListFlows().data?.status === 200;
  const profileQuery = useProfilesGetProfile(profileId);
  const materialsQuery = useProfileMaterialsListMaterials(profileId);

  const profile = profileQuery.data?.status === 200 ? profileQuery.data.data : null;
  const materials = materialsQuery.data?.status === 200 ? materialsQuery.data.data.items : [];
  const missing =
    profileQuery.isError ||
    materialsQuery.isError ||
    (profileQuery.data !== undefined && profileQuery.data.status !== 200);
  const { refetch } = materialsQuery;
  const reload = useCallback(() => void refetch(), [refetch]);

  if (missing)
    return (
      <main>
        <EmptyState title="Профиль не найден." action={<Link to="/">К профилям</Link>} />
      </main>
    );
  if (!profile)
    return (
      <main>
        <Loading />
      </main>
    );

  const context: ProfileContext = {
    profile,
    materials,
    openUpload: () => setUploading(true),
    reload,
  };

  // On paper only the screen prints (a Digest, a Textbook): no menu, and no row of columns.
  return (
    <div className="flex flex-wrap gap-8 print:block">
      <nav className="flex min-w-56 flex-col items-start gap-3 print:hidden">
        <Text as="h1" variant="title">
          {profile.name}
        </Text>
        <Link to="/">Сменить язык</Link>
        {team && <Link to="/team/flows">Схемы процессов</Link>}
        <Button type="button" onClick={context.openUpload}>
          Загрузить материал
        </Button>
        <NavLink to="textbook">Учебник</NavLink>
        <Section title="Материалы">
          {materials.length === 0 ? (
            <Text>Пока нет</Text>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {materials.map((m) => (
                <li key={m.id}>
                  <NavLink to={`materials/${m.id}`}>{materialTitle(m)}</NavLink>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </nav>
      <Outlet context={context} />
      {uploading && (
        <UploadDialog
          profileId={profile.id}
          onClose={() => setUploading(false)}
          onUploaded={(materialId) => {
            setUploading(false);
            void navigate(`/profiles/${profile.id}/materials/${materialId}`);
          }}
        />
      )}
    </div>
  );
}
