import { useOutletContext } from "react-router";
import type { MaterialSummary, Profile } from "../../../../libs/contract/src/client/api.schemas.ts";

/** What ProfileLayout gives the screen in its `Outlet`: the Profile, its Materials and two actions. */
export interface ProfileContext {
  profile: Profile;
  materials: MaterialSummary[];
  openUpload: () => void;
  /** Re-reads the list of Materials, e.g. when a Material finished Processing. */
  reload: () => void;
}

export const useProfile = () => useOutletContext<ProfileContext>();
