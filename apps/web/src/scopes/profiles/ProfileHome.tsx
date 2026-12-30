import { useProfilesListProfiles } from "@airepetitor/contract/react-query";
import { Navigate } from "react-router";
import { Button } from "@/components/ui/button.tsx";
import { Doodles } from "@/components/kit/doodles.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { lessonToOpen } from "@/shared/lastOpened.ts";
import { useProfile } from "@/shared/profile.ts";

/** The notebook of a class with no lesson yet. Its lessons come from the Tutor. */
function EmptyClass({ profileId }: { profileId: string }) {
  const { data: res } = useProfilesListProfiles();
  const list = res?.status === 200 ? res.data : undefined;
  const tutor = list?.classes.find((c) => c.id === profileId)?.tutorName ?? "преподаватель";

  return (
    <main className="flex-1">
      <EmptyState
        title="Вы в классе"
        description={`Урока пока нет. Когда ${tutor} его выдаст, он появится здесь.`}
      />
      <Doodles screen="lesson" place="both" />
    </main>
  );
}

/** Opens the last lesson of this device, or the newest. With no lessons, asks for the first material. */
export function ProfileHome() {
  const { profile, materials, openUpload } = useProfile();
  const lesson = lessonToOpen(profile.id, materials);

  if (lesson !== undefined)
    return <Navigate to={`/profiles/${profile.id}/materials/${lesson}`} replace />;

  if (profile.classroomId) return <EmptyClass profileId={profile.id} />;

  // In a read-only notebook the upload goes into the own notebook of the language (ProfileLayout).
  const { readOnly } = profile;
  return (
    <main className="flex-1">
      <EmptyState
        title={readOnly ? "Уроков здесь нет" : "Загрузите первый материал"}
        description={
          readOnly
            ? "Новый урок попадёт в вашу личную тетрадь."
            : "Репетитор сделает из него конспект и дополнит учебник."
        }
        action={
          <Button type="button" onClick={openUpload}>
            {readOnly ? "Загрузить урок" : "Загрузить материал"}
          </Button>
        }
      />
      <Doodles screen="lesson" place="both" />
    </main>
  );
}
