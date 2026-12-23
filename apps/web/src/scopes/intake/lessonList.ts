import {
  type ProfileMaterialsListMaterialsQueryResult,
  getProfileMaterialsListMaterialsQueryKey,
} from "@airepetitor/contract/react-query";
import type { QueryClient } from "@tanstack/react-query";

/** Takes a removed Material out of the cached list of lessons, before the list is read again. */
export function dropFromLessons(queryClient: QueryClient, profileId: string, materialId: string) {
  queryClient.setQueryData<ProfileMaterialsListMaterialsQueryResult>(
    getProfileMaterialsListMaterialsQueryKey(profileId),
    (old) =>
      old?.status === 200
        ? { ...old, data: { items: old.data.items.filter((m) => m.id !== materialId) } }
        : old,
  );
}
