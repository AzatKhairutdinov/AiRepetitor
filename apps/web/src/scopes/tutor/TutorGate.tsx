import { useTutorClassesListClasses } from "@airepetitor/contract/react-query";
import { Link, Outlet } from "react-router";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { Failure, Sheet } from "./Failure.tsx";
import { readFailure } from "./reasons.ts";

/**
 * Reads the classes of the Tutor before a screen of the cabinet. A person with no Tutor access gets
 * the reason and the way to their lessons.
 */
export function TutorGate() {
  const query = useTutorClassesListClasses();
  const res = query.data;
  if (res?.status === 200) return <Outlet context={res.data.items} />;
  const reason = readFailure(res, query.isError);
  return (
    <Sheet>
      {reason === undefined ? (
        <Loading />
      ) : res?.status === 403 ? (
        <>
          <Text>{reason}</Text>
          <Button asChild variant="link" size="flush">
            <Link to="/">Перейти к занятиям</Link>
          </Button>
        </>
      ) : (
        <Failure reason={reason} onRetry={() => void query.refetch()} />
      )}
    </Sheet>
  );
}
