import { Navigate } from "react-router";
import { Button } from "@/components/ui/button.tsx";
import { Doodles } from "@/components/kit/doodles.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { lessonToOpen } from "@/shared/lastOpened.ts";
import { useProfile } from "@/shared/profile.ts";

/** Opens the last lesson of this device, or the newest. With no lessons, asks for the first material. */
export function ProfileHome() {
  const { profile, materials, openUpload } = useProfile();
  const lesson = lessonToOpen(profile.id, materials);

  if (lesson !== undefined)
    return <Navigate to={`/profiles/${profile.id}/materials/${lesson}`} replace />;

  return (
    <main className="flex-1">
      <EmptyState
        title="Загрузите первый материал"
        description="Репетитор сделает из него конспект и дополнит учебник."
        action={
          <Button type="button" onClick={openUpload}>
            Загрузить материал
          </Button>
        }
      />
      <Doodles screen="lesson" place="both" />
    </main>
  );
}
