import { Link } from "react-router";
import { Tick } from "@/components/kit/drawn.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Spread, SpreadRow } from "@/components/kit/spread.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { materialTitle } from "@/shared/labels.ts";
import type { ClassLesson } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { ClassPicker } from "./ClassPicker.tsx";
import { useClass } from "./classroom.ts";
import { Failure } from "./Failure.tsx";
import { LESSON_STATE, type LessonState, lessonDate, lessonState } from "./lessonStatus.ts";
import { NewLesson } from "./NewLesson.tsx";
import { readFailure } from "./reasons.ts";
import { useLessons } from "./useLessons.ts";

/** Where a lesson stands: «Готовится», «Проверьте» or «Выдан». */
function State({ state }: { state: LessonState }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      {state === "given" && <Tick />}
      <Text as="span" variant={state === "check" ? "body" : "muted"}>
        {state === "check" ? <strong>{LESSON_STATE[state]}</strong> : LESSON_STATE[state]}
      </Text>
    </span>
  );
}

function LessonRow({ classId, lesson }: { classId: string; lesson: ClassLesson }) {
  return (
    <li className="border-b border-border py-1">
      <Button asChild variant="row" size="row">
        <Link to={`/tutor/classes/${classId}/lessons/${lesson.id}`}>
          <span className="flex min-w-0 flex-col">
            <span className="text-lg font-bold">{materialTitle(lesson)}</span>
            <Text as="span" variant="muted">
              {lessonDate(lesson.createdAt)}
            </Text>
          </span>
          <State state={lessonState(lesson)} />
        </Link>
      </Button>
    </li>
  );
}

/** «Уроки» of a class: its lessons at the left, «Новый урок» at the right. */
export function Lessons() {
  const { classroom } = useClass();
  const query = useLessons(classroom.id);
  const lessons = query.data?.status === 200 ? query.data.data.items : undefined;
  const unread = readFailure(query.data, query.isError);
  return (
    <Spread>
      <SpreadRow
        left={
          <div className="flex flex-col gap-4">
            <ClassPicker />
            {unread !== undefined && (
              <Failure reason={unread} onRetry={() => void query.refetch()} />
            )}
            {unread === undefined && !lessons && <Loading />}
            {lessons?.length === 0 && (
              <Text>Уроков пока нет. Загрузите первый на правом листе.</Text>
            )}
            {lessons && lessons.length > 0 && (
              <ul className="m-0 list-none p-0">
                {lessons.map((lesson) => (
                  <LessonRow key={lesson.id} classId={classroom.id} lesson={lesson} />
                ))}
              </ul>
            )}
          </div>
        }
        // Another class starts an empty lesson.
        right={<NewLesson key={classroom.id} classroom={classroom} />}
      />
    </Spread>
  );
}
