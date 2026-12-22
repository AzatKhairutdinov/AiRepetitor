import {
  useProfileMaterialsListMaterials,
  useProfilesGetProfile,
} from "@airepetitor/contract/react-query";
import { Suspense, useCallback, useState } from "react";
import { Link, NavLink, Outlet, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog.tsx";
import { Text } from "@/components/ui/text.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Section } from "@/components/kit/section.tsx";
import { materialTitle } from "@/shared/labels.ts";
import type { ProfileContext } from "@/shared/profile.ts";
import { UploadDialog } from "../intake/index.ts";

/** Top row with the language name and «Меню», which opens a panel (Загрузить материал, Учебник, Материалы); the screen takes the full width. */
export function ProfileLayout() {
  const { profileId = "" } = useParams();
  const navigate = useNavigate();
  const [uploading, setUploading] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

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

  const closeMenu = () => setMenuOpen(false);

  // On paper only the screen prints (a Digest, a Textbook): no top row and no panel.
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Text as="h1" variant="title">
          {profile.name}
        </Text>
        <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
          <DialogTrigger asChild>
            <Button type="button" variant="outline">
              Меню
            </Button>
          </DialogTrigger>
          <DialogContent
            side="left"
            closeLabel="Закрыть"
            aria-describedby={undefined}
            // «Загрузить материал» opens the upload window, which keeps the focus, not the «Меню» button.
            onCloseAutoFocus={(event) => uploading && event.preventDefault()}
          >
            <DialogTitle>Меню</DialogTitle>
            <nav className="flex flex-col items-start gap-3">
              <Button
                type="button"
                onClick={() => {
                  closeMenu();
                  context.openUpload();
                }}
              >
                Загрузить материал
              </Button>
              <NavLink to="textbook" onClick={closeMenu}>
                Учебник
              </NavLink>
              <Section title="Материалы">
                {materials.length === 0 ? (
                  <Text>Пока нет</Text>
                ) : (
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {materials.map((m) => (
                      <li key={m.id}>
                        <NavLink to={`materials/${m.id}`} onClick={closeMenu}>
                          {materialTitle(m)}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            </nav>
          </DialogContent>
        </Dialog>
      </div>
      <Suspense fallback={<Loading />}>
        <Outlet context={context} />
      </Suspense>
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
