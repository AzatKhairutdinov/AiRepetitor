import { useProfilesListProfiles } from "@airepetitor/contract/react-query";
import { useOutletContext } from "react-router";
import type { MaterialSummary, Profile } from "../../../../libs/contract/src/client/api.schemas.ts";
import { notebookName } from "./labels.ts";

/** What ProfileLayout gives the screen in its `Outlet`: the Profile, its Materials and two actions. */
export interface ProfileContext {
  profile: Profile;
  materials: MaterialSummary[];
  openUpload: () => void;
  /** Re-reads the list of Materials, e.g. when a Material finished Processing. */
  reload: () => void;
}

export const useProfile = () => useOutletContext<ProfileContext>();

/** The notebook on the screen as its download names it: the name is the one of the window of the name. */
export function useNotebook({ id, language, name, formerClass, classroomId }: Profile) {
  // A Profile does not hold the class and the Tutor of a class notebook: the list of the shell does.
  const { data: res } = useProfilesListProfiles({
    query: { enabled: classroomId !== undefined, staleTime: Infinity },
  });
  const ofClass = res?.status === 200 ? res.data.classes.find((c) => c.id === id) : undefined;
  return { id, language, name: notebookName(ofClass ?? { name, formerClass }) };
}
