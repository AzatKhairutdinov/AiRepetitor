// What a person reads one time after a Tutor removed them from a class.
import {
  getProfilesListProfilesQueryKey,
  type profilesListProfilesResponse,
  useProfilesListProfiles,
  useProfilesReadRemovalMessage,
} from "@airepetitor/contract/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Text } from "@/components/ui/text.tsx";
import { notebookName } from "@/shared/labels.ts";
import type { Profile } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DownloadButton } from "../lifecycle/index.ts";

/**
 * The words of the message and its buttons. An account with no e-mail is asked to add one, because
 * the Tutor can no longer give it a new password; «Позже» puts that off. «Скачать всё» gives the
 * notebook that came from the class, and leaves the message open.
 */
export function RemovalText({
  askEmail,
  profiles,
  onClose,
}: {
  askEmail: boolean;
  /** The own notebooks: the server marks the one that came from the class. */
  profiles: readonly Profile[];
  onClose: () => void;
}) {
  // More than one after two removals with no read between: the button then asks which one.
  const fromClass = profiles
    .filter((p) => p.removalMessageDue)
    .map((p) => ({ id: p.id, language: p.language, name: notebookName(p) }));
  return (
    <>
      <DialogHeader>
        <DialogTitle className="leading-normal">Вы больше не в классе.</DialogTitle>
        <DialogDescription>Уроки остались у вас, теперь это ваша личная тетрадь.</DialogDescription>
      </DialogHeader>
      {askEmail && (
        <Text>
          Добавьте почту в «Мои данные»: преподаватель больше не сможет выдать вам новый пароль.
        </Text>
      )}
      <DownloadButton target={{ part: "notebook", notebooks: fromClass }} />
      <DialogFooter>
        {askEmail ? (
          <>
            <Button type="button" variant="outline" onClick={onClose}>
              Позже
            </Button>
            <Button asChild>
              <Link to="/account" onClick={onClose}>
                Добавить почту
              </Link>
            </Button>
          </>
        ) : (
          <Button type="button" onClick={onClose}>
            Понятно
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

/** The window of the message, while it is not read. Closing it in any way marks it as read. */
export function RemovalMessage() {
  const { data: res } = useProfilesListProfiles();
  const queryClient = useQueryClient();
  // A save that fails brings the message back with a later read of the list.
  const read = useProfilesReadRemovalMessage({ mutation: { retry: 2 } });
  const list = res?.status === 200 ? res.data : undefined;
  if (!list?.removalMessageDue) return null;

  const close = () => {
    // The window goes at once; it does not wait for the save.
    queryClient.setQueryData<profilesListProfilesResponse>(
      getProfilesListProfilesQueryKey(),
      (old) =>
        old?.status === 200 ? { ...old, data: { ...old.data, removalMessageDue: false } } : old,
    );
    read.mutate();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent closeLabel="Закрыть">
        <RemovalText askEmail={!list.email} profiles={list.items} onClose={close} />
      </DialogContent>
    </Dialog>
  );
}
