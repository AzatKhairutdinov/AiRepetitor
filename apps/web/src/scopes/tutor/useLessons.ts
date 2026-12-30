import { useTutorClassesListLessons } from "@airepetitor/contract/react-query";
import { POLL_MS } from "@/shared/processing.ts";
import { lessonState } from "./lessonStatus.ts";

/** The lessons of a class, the newest first, read again while one of them is prepared. */
export const useLessons = (classId: string) =>
  useTutorClassesListLessons(classId, {
    query: {
      refetchInterval: (query) => {
        const res = query.state.data;
        const preparing =
          res?.status === 200 && res.data.items.some((l) => lessonState(l) === "preparing");
        return preparing ? POLL_MS : false;
      },
    },
  });
