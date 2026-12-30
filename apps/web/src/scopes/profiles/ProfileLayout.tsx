import {
  useProfileMaterialsListMaterials,
  useProfilesGetProfile,
  useProfilesListProfiles,
} from "@airepetitor/contract/react-query";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Link, Outlet, useNavigate, useParams } from "react-router";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { rememberLesson, rememberProfile } from "@/shared/lastOpened.ts";
import type { ProfileContext } from "@/shared/profile.ts";
import { profileRowClass } from "@/shared/profileRow.ts";
import { UploadDialog } from "../intake/index.ts";
import { RemovalMessage } from "./RemovalMessage.tsx";
import { uploadTarget } from "./uploadTarget.ts";

/** Gives the screens of one language its lessons, and remembers what this device opened last. */
export function ProfileLayout() {
  const { profileId = "", materialId } = useParams();
  const navigate = useNavigate();
  const [uploading, setUploading] = useState(false);

  const list = useProfilesListProfiles().data;
  const profileQuery = useProfilesGetProfile(profileId);
  const materialsQuery = useProfileMaterialsListMaterials(profileId);

  const profile = profileQuery.data?.status === 200 ? profileQuery.data.data : null;
  const materials = materialsQuery.data?.status === 200 ? materialsQuery.data.data.items : [];
  // A later read of the list that fails leaves the screen on the lessons it has.
  const missing =
    profileQuery.isError ||
    (materialsQuery.isError && !materialsQuery.data) ||
    (profileQuery.data !== undefined && profileQuery.data.status !== 200);
  const { refetch } = materialsQuery;
  const reload = useCallback(() => void refetch(), [refetch]);

  const id = profile?.id;
  const opened = materials.some((m) => m.id === materialId) ? materialId : undefined;
  useEffect(() => {
    if (id === undefined) return;
    rememberProfile(id);
    if (opened !== undefined) rememberLesson(id, opened);
  }, [id, opened]);

  if (missing)
    return (
      <main>
        <EmptyState title="Профиль не найден." action={<Link to="/">К профилям</Link>} />
      </main>
    );
  // The home page picks a lesson from the list, so the screens wait for it.
  if (!profile || !materialsQuery.data)
    return (
      <main>
        <Loading />
      </main>
    );

  const uploadTo = uploadTarget(profile, list?.status === 200 ? list.data.items : []);

  const context: ProfileContext = {
    profile,
    materials,
    openUpload: () => setUploading(true),
    reload,
  };

  return (
    <div className={profileRowClass}>
      <Suspense fallback={<Loading />}>
        <Outlet context={context} />
      </Suspense>
      {uploading && (
        <UploadDialog
          profileId={uploadTo}
          onClose={() => setUploading(false)}
          onUploaded={(materialId) => {
            setUploading(false);
            void navigate(`/profiles/${uploadTo}/materials/${materialId}`);
          }}
        />
      )}
      <RemovalMessage />
    </div>
  );
}
