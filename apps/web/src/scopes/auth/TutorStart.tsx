import { useProfilesListProfiles } from "@airepetitor/contract/react-query";
import { Link, Navigate } from "react-router";
import { CentredPage } from "@/components/kit/centred-page.tsx";
import { EntrySheet } from "@/components/kit/entry-sheet.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";

/**
 * Where «Создать аккаунт» as «Репетитор» leads: «Первый класс» for a let-in person, else why not yet
 * and the way on as a learner.
 */
export function TutorStart() {
  const { data: res, isPending } = useProfilesListProfiles();
  if (isPending)
    return (
      <CentredPage>
        <Loading />
      </CentredPage>
    );
  if (res?.status === 200 && res.data.tutor) return <Navigate to="/tutor" replace />;
  return (
    <EntrySheet title="Кабинет репетитора">
      <Text>Кабинет репетитора пока в пробном режиме. Сейчас вы можете заниматься как ученик.</Text>
      <Button asChild size="xl" className="mt-2 w-full">
        <Link to="/" replace>
          Продолжить как ученик
        </Link>
      </Button>
    </EntrySheet>
  );
}
