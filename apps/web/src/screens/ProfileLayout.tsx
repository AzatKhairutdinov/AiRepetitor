import {
  useProfileMaterialsListMaterials,
  useProfilesGetProfile,
  useTeamListFlows,
} from "@airepetitor/contract/react-query";
import { useCallback, useState } from "react";
import { Link, NavLink, Outlet, useNavigate, useOutletContext, useParams } from "react-router";
import type { MaterialSummary, Profile } from "../../../../libs/contract/src/client/api.schemas.ts";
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
        Профиль не найден. <Link to="/">К профилям</Link>
      </main>
    );
  if (!profile) return <main>Загрузка…</main>;

  const context: ProfileContext = {
    profile,
    materials,
    openUpload: () => setUploading(true),
    reload,
  };

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "2rem" }}>
      <nav style={{ minWidth: "14rem" }}>
        <h1>{profile.name}</h1>
        <Link to="/">Сменить язык</Link>
        {team && (
          <p>
            <Link to="/team/flows">Схемы процессов</Link>
          </p>
        )}
        <p>
          <button type="button" onClick={context.openUpload}>
            Загрузить материал
          </button>
        </p>
        <p>
          <NavLink to="textbook">Учебник</NavLink>
        </p>
        <h2>Материалы</h2>
        {materials.length === 0 ? (
          <p>Пока нет</p>
        ) : (
          <ul>
            {materials.map((m) => (
              <li key={m.id}>
                <NavLink to={`materials/${m.id}`}>{materialTitle(m)}</NavLink>
              </li>
            ))}
          </ul>
        )}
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
