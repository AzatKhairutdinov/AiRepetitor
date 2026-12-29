import {
  getMaterialsGetMaterialQueryOptions,
  useMaterialsConfirmUpload,
  useMaterialsDeleteMaterial,
  useMaterialsSignUpload,
  useProfileMaterialsCreateMaterial,
} from "@airepetitor/contract/react-query";
import { checkFile } from "@airepetitor/formats";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { dropFromLessons } from "./lessonList.ts";
import {
  AlreadyAccepted,
  ApiReason,
  MaterialRemoved,
  type Outgoing,
  type Sender,
  type UploadApi,
  createUploadSession,
  loadSender,
  mediaDuration,
  sendingStopped,
} from "./upload.ts";

/** A file the Learner picked for a lesson. */
export interface Picked {
  id: string;
  file: File;
  durationSeconds?: number;
  /** Why the file cannot be sent, shown right under it. */
  problem?: string;
  /** From 0 to 1. */
  progress: number;
}

/**
 * The files of one lesson to upload: the check of each, its progress and the calls that send them.
 * The upload window and the files step of the entry share it.
 */
export function useUploadFiles() {
  const [picked, setPicked] = useState<Picked[]>([]);
  const nextId = useRef(0);
  const sender = useRef<Promise<Sender>>(undefined);
  const createMaterial = useProfileMaterialsCreateMaterial();
  const confirmUpload = useMaterialsConfirmUpload();
  const deleteMaterial = useMaterialsDeleteMaterial();
  const signUpload = useMaterialsSignUpload();
  const queryClient = useQueryClient();

  // Uppy loads when the files may be picked, not with the main code; a failed load is tried again on the next call.
  const load = useCallback(() => {
    sender.current ??= loadSender((id, fraction) =>
      setPicked((current) => current.map((p) => (p.id === id ? { ...p, progress: fraction } : p))),
    ).catch((e: unknown) => {
      sender.current = undefined;
      throw e;
    });
    return sender.current;
  }, []);
  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  async function add(files: ArrayLike<File>) {
    const next = await Promise.all(
      Array.from(files).map(async (file): Promise<Picked> => {
        const durationSeconds = await mediaDuration(file);
        const verdict = checkFile({
          fileName: file.name,
          mimeType: file.type,
          size: file.size,
          durationSeconds,
        });
        return {
          id: `file-${nextId.current++}`,
          file,
          ...(durationSeconds === undefined ? {} : { durationSeconds }),
          ...(verdict.ok ? {} : { problem: verdict.reason }),
          progress: 0,
        };
      }),
    );
    setPicked((current) => [...current, ...next]);
  }

  const remove = (id: string) => setPicked((current) => current.filter((p) => p.id !== id));

  const apiFor = (
    profileId: string,
    onCreated?: (materialId: string) => Promise<void>,
  ): UploadApi => ({
    async createMaterial(sources, title, skipped) {
      const created = await createMaterial.mutateAsync({
        profileId,
        data: {
          ...(title ? { title } : {}),
          sources,
          ...(skipped.length > 0 ? { skipped } : {}),
        },
      });
      if (created.status !== 201) throw new ApiReason(created.data.message);
      const { material, uploads } = created.data;
      await onCreated?.(material.id);
      return { id: material.id, uploads };
    },
    async signUpload(materialId, sourceId, call) {
      const signed = await signUpload.mutateAsync({ materialId, sourceId, data: call });
      if (signed.status !== 200) throw new ApiReason(signed.data.message);
      return signed.data;
    },
    async confirm(materialId) {
      const confirmed = await confirmUpload.mutateAsync({ materialId });
      if (confirmed.status === 404) {
        dropFromLessons(queryClient, profileId, materialId);
        throw new MaterialRemoved(confirmed.data.message);
      }
      if (confirmed.status !== 200) throw new ApiReason(confirmed.data.message);
      return confirmed.data.status;
    },
    async deleteMaterial(materialId) {
      const deleted = await deleteMaterial.mutateAsync({ materialId });
      if (deleted.status === 409) throw new AlreadyAccepted(deleted.data.message);
      // A Material that is gone already is as good as deleted.
      if (deleted.status !== 204 && deleted.status !== 404) throw new Error(deleted.data.message);
      // Here, not where the window closes: the removal may end after the window is gone.
      dropFromLessons(queryClient, profileId, materialId);
    },
  });

  return {
    picked,
    add,
    remove,
    /** What to send: the files that passed the check, and the name and reason of each other one. */
    batch() {
      const files = picked
        .filter((p) => !p.problem)
        .map(({ id, file, durationSeconds }): Outgoing => ({
          id,
          file,
          source: {
            fileName: file.name,
            mimeType: file.type,
            size: file.size,
            ...(durationSeconds === undefined ? {} : { durationSeconds }),
          },
        }));
      // A file with a problem is left out, and the Chat tells the Learner which and why.
      const skipped = picked.flatMap((p) =>
        p.problem ? [{ fileName: p.file.name, reason: p.problem }] : [],
      );
      return { files, skipped };
    },
    /**
     * A new upload into a language of the Learner. It takes a sender of its own, because a sender
     * keeps its files. `onCreated` runs once the Material is made, before its files go; it must not
     * throw.
     */
    session(profileId: string, onCreated?: (materialId: string) => Promise<void>) {
      setPicked((current) => current.map((p) => ({ ...p, progress: 0 })));
      return createUploadSession(apiFor(profileId, onCreated), () => {
        const taken = load();
        sender.current = undefined;
        return taken;
      });
    },
    /**
     * Deletes the Material an earlier upload left unfinished; false when the server took its files,
     * and then the Material stays. Throws when it could not tell or could not delete.
     */
    async removeUnfinished(materialId: string) {
      // The server also deletes a ready or a failed lesson, so the lesson is read first.
      const options = getMaterialsGetMaterialQueryOptions(materialId);
      const read = await queryClient.fetchQuery({ ...options, staleTime: 0 });
      if (read.status === 404) return true;
      if (read.status !== 200) throw new Error(read.data.message);
      if (!sendingStopped(read.data)) return false;
      try {
        await apiFor(read.data.profileId).deleteMaterial(materialId);
        return true;
      } catch (e) {
        if (e instanceof AlreadyAccepted) return false;
        throw e;
      }
    },
  };
}
