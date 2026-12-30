// «Тренажёр» of one Profile: the start screen, then the session or «Домашка».
import {
  useTrainerGetStart,
  useTrainerNextTask,
  useTrainerPrepareRules,
  useTrainerStartWorkout,
} from "@airepetitor/contract/react-query";
import { useState } from "react";
import { Doodles } from "@/components/kit/doodles.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Text } from "@/components/ui/text.tsx";
import { useProfile } from "@/shared/profile.ts";
import { hasTrainer } from "@/shared/trainer.ts";
import { canRecord } from "@/shared/voice/recorder.ts";
import type {
  Profile,
  Workout,
  WorkoutMinutes,
  WorkoutTask,
  MaterialSummary,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { FAILED, Failure, NO_LINK, type Problem } from "./Failure.tsx";
import { HomeworkCard, lessonName } from "./HomeworkCard.tsx";
import { HomeworkScreen } from "./HomeworkScreen.tsx";
import { SEND_AGAIN, SessionScreen } from "./SessionScreen.tsx";
import { StartView } from "./StartView.tsx";

function Trainer({
  profile,
  materials,
  openUpload,
}: {
  profile: Profile;
  materials: readonly MaterialSummary[];
  openUpload: () => void;
}) {
  const supported = hasTrainer(profile.language);
  const {
    data: res,
    isError,
    refetch,
  } = useTrainerGetStart(profile.id, { query: { enabled: supported } });
  const startWorkout = useTrainerStartWorkout();
  const firstTask = useTrainerNextTask(SEND_AGAIN);
  const prepareRules = useTrainerPrepareRules(SEND_AGAIN);
  const [session, setSession] = useState<{ workout: Workout; first: WorkoutTask }>();
  const [problem, setProblem] = useState<Problem>();
  const [starting, setStarting] = useState(false);
  // The first task waits for the preparation of the rule tasks, and the page says so.
  const [awaitingRules, setAwaitingRules] = useState(false);
  // The lesson whose «Домашка» is open.
  const [homework, setHomework] = useState<{ materialId: string; lesson: string; made: boolean }>();

  const leave = () => {
    setSession(undefined);
    setHomework(undefined);
    void refetch();
  };

  const begin = async (minutes: WorkoutMinutes) => {
    setSession(undefined);
    setProblem(undefined);
    setStarting(true);
    const failed = (reason: string) =>
      setProblem({ reason, action: "Повторить", run: () => void begin(minutes) });
    try {
      const started = await startWorkout.mutateAsync({ profileId: profile.id, data: { minutes } });
      // The words can be gone since the screen opened: read again what it offers.
      if (started.status === 409) return leave();
      if (started.status !== 201) return failed(started.data.message || FAILED);
      const ids = { profileId: profile.id, workoutId: started.data.id };
      // The rule tasks are prepared while the Learner does the first tasks.
      const preparing = prepareRules.mutateAsync(ids).catch(() => undefined);
      // A browser that cannot record gets no task with voice from the start.
      const data = { activeSeconds: 0, ...(!canRecord() && { noVoice: true }) };
      const askFirst = () => firstTask.mutateAsync({ ...ids, data });
      let first = await askFirst();
      if (first.status !== 200) return failed(first.data.message || FAILED);
      if (!first.data.task) {
        // With rules and no words, the first task waits for the preparation.
        setAwaitingRules(true);
        const prepared = await preparing;
        if (!prepared) return failed(NO_LINK);
        if (prepared.status !== 200) return failed(prepared.data.message || FAILED);
        first = await askFirst();
        if (first.status !== 200) return failed(first.data.message || FAILED);
        if (!first.data.task) return prepared.data.reason ? failed(prepared.data.reason) : leave();
      }
      setSession({ workout: started.data, first: first.data.task });
    } catch {
      failed(NO_LINK);
    } finally {
      setStarting(false);
      setAwaitingRules(false);
    }
  };

  // A typed address can name a language that the menu does not link to.
  if (!supported)
    return (
      <main aria-label="Тренажёр">
        <EmptyState title="Тренажёр для этого языка скоро появится." />
        <Doodles screen="trainer" place="corner" />
      </main>
    );
  if (session)
    return (
      <SessionScreen
        key={session.workout.id}
        profileId={profile.id}
        language={profile.language}
        {...session}
        onAgain={() => void begin(10)}
        onLeave={leave}
      />
    );
  if (homework)
    return (
      <HomeworkScreen
        key={homework.materialId}
        profileId={profile.id}
        language={profile.language}
        languageName={profile.name}
        {...homework}
        // Its failed gaps changed what a session has to ask.
        onLeave={leave}
      />
    );
  if ((isError && !res) || (res && res.status !== 200))
    return (
      <main className="w-full min-w-0">
        <Failure
          reason="Не удалось открыть Тренажёр."
          action="Повторить"
          run={() => void refetch()}
        />
      </main>
    );
  if (!res || starting)
    return (
      <main>
        {awaitingRules ? (
          <Text variant="muted" role="status">
            Готовим задания по грамматике, это займёт до минуты
          </Text>
        ) : (
          <Loading />
        )}
      </main>
    );
  // What «Домашка» says where the person cannot load a lesson into this notebook.
  const noHomework = profile.classroomId
    ? "Домашка появится, когда преподаватель выдаст урок."
    : profile.readOnly
      ? "Домашки по урокам класса закрыты."
      : undefined;
  return (
    <StartView
      {...res.data}
      classNotebook={!!profile.classroomId}
      problem={problem}
      homework={
        <HomeworkCard
          profileId={profile.id}
          materials={materials}
          empty={noHomework}
          onOpen={(lesson) =>
            setHomework({
              materialId: lesson.materialId,
              lesson: lessonName(materials, lesson),
              made: lesson.state !== "new",
            })
          }
        />
      }
      onPick={(minutes) => void begin(minutes)}
      onUpload={openUpload}
    />
  );
}

export function TrainerScreen() {
  const { profile, materials, openUpload } = useProfile();
  // Each language has its own session.
  return (
    <Trainer key={profile.id} profile={profile} materials={materials} openUpload={openUpload} />
  );
}
