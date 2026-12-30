import {
  getTutorClassesGetJournalQueryKey,
  getTutorClassesListClassesQueryKey,
  useTutorClassesAddLearner,
  useTutorClassesGetJournal,
  useTutorClassesRemoveLearner,
} from "@airepetitor/contract/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";
import { TickBox, Wave } from "@/components/kit/drawn.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Spread, SpreadRow } from "@/components/kit/spread.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Field, FieldError, FieldLabel } from "@/components/ui/field.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import type { Journal as JournalData } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { ClassPicker } from "./ClassPicker.tsx";
import { useClass } from "./classroom.ts";
import { Failure } from "./Failure.tsx";
import { ClassMistakes, LearnerPanel } from "./LearnerPanel.tsx";
import { lessonDate } from "./lessonStatus.ts";
import { readFailure, sendFailure } from "./reasons.ts";

// Narrow columns, so the five of them fit a phone.
const nameCellClass = "pr-1 pl-0 align-middle print:pr-3";
const markCellClass = "px-1 text-center align-middle first:pl-1";

/** The name of a row, which chooses what the right sheet shows. A long word breaks, so a phone fits. */
function RowName({
  chosen,
  onClick,
  children,
}: {
  chosen: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <Button
      type="button"
      variant="underline"
      size="underline"
      className="text-left whitespace-normal wrap-anywhere"
      aria-pressed={chosen}
      onClick={onClick}
    >
      {children}
      {chosen && <Wave className="absolute bottom-0 left-0 w-full" />}
    </Button>
  );
}

/** «Домашка» of the last three given lessons and «Дней из 7», a row for each learner. */
function JournalTable({
  journal,
  chosen,
  onChoose,
}: {
  journal: JournalData;
  chosen?: string;
  onChoose: (learnerId: string | undefined) => void;
}) {
  const { lessons, learners } = journal;
  return (
    <Table className="text-base">
      <TableHeader>
        <TableRow>
          <TableHead className={nameCellClass}>Домашка</TableHead>
          {lessons.map((lesson) => (
            <TableHead key={lesson.id} className={markCellClass}>
              {lessonDate(lesson.createdAt)}
            </TableHead>
          ))}
          <TableHead className={markCellClass}>Дней из 7</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {learners.length > 0 && (
          <TableRow>
            <TableCell colSpan={lessons.length + 2} className={nameCellClass}>
              <RowName chosen={chosen === undefined} onClick={() => onChoose(undefined)}>
                Весь класс
              </RowName>
            </TableCell>
          </TableRow>
        )}
        {learners.map((learner) => (
          <TableRow key={learner.id}>
            <TableCell className={nameCellClass}>
              <RowName chosen={chosen === learner.id} onClick={() => onChoose(learner.id)}>
                {learner.name}
              </RowName>
            </TableCell>
            {learner.entered ? (
              <>
                {lessons.map((lesson, i) => (
                  <TableCell key={lesson.id} className={markCellClass}>
                    <TickBox
                      checked={learner.homework[i] ?? false}
                      label={learner.homework[i] ? "Сделана" : "Не сделана"}
                    />
                  </TableCell>
                ))}
                <TableCell className={markCellClass}>{learner.days}</TableCell>
              </>
            ) : (
              <TableCell
                colSpan={lessons.length + 1}
                className={cn(markCellClass, "text-muted-foreground")}
              >
                Ждём входа
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** «Новый ученик»: a name is all it asks. */
function AddLearner({ onAdded }: { onAdded: (learnerId: string) => Promise<void> }) {
  const { classroom } = useClass();
  const [name, setName] = useState("");
  const [asked, setAsked] = useState(false);
  const [problem, setProblem] = useState<string>();
  const addLearner = useTutorClassesAddLearner();
  const noName = asked && !name.trim();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setAsked(true);
    setProblem(undefined);
    if (!name.trim() || addLearner.isPending) return;
    let id = "";
    const reason = await sendFailure(async () => {
      const res = await addLearner.mutateAsync({
        classId: classroom.id,
        data: { name: name.trim() },
      });
      if (res.status === 201) id = res.data.id;
      return res;
    });
    if (reason) return setProblem(reason);
    setName("");
    setAsked(false);
    await onAdded(id);
  }

  return (
    <form noValidate className="flex flex-col items-start gap-2" onSubmit={(e) => void submit(e)}>
      <Field className="self-stretch">
        <FieldLabel htmlFor="new-learner">Новый ученик</FieldLabel>
        <Input
          id="new-learner"
          variant="entry"
          maxLength={100}
          placeholder="Имя"
          autoComplete="off"
          aria-invalid={noName}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {noName && <FieldError>Впишите имя</FieldError>}
      </Field>
      {problem && <Failure reason={problem} />}
      <Button type="submit" variant="link" size="flush" disabled={addLearner.isPending}>
        Добавить в класс
      </Button>
    </form>
  );
}

function ClassJournal() {
  const { classroom } = useClass();
  const query = useTutorClassesGetJournal(classroom.id);
  const removeLearner = useTutorClassesRemoveLearner();
  const queryClient = useQueryClient();
  // The learner of the right sheet; none for the whole class.
  const [chosen, setChosen] = useState<string>();
  const [said, setSaid] = useState<string>();
  const right = useRef<HTMLDivElement>(null);
  const journal = query.data?.status === 200 ? query.data.data : undefined;
  const unread = readFailure(query.data, query.isError);
  const learner = journal?.learners.find((l) => l.id === chosen);

  const refresh = () =>
    Promise.all(
      [
        getTutorClassesGetJournalQueryKey(classroom.id),
        // «Кому выдать» reads the learners of the class.
        getTutorClassesListClassesQueryKey(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );

  /** On a phone the right sheet stands under the left one, so the page moves to it. */
  function choose(learnerId: string | undefined) {
    setSaid(undefined);
    setChosen(learnerId);
    right.current?.scrollIntoView({ block: "nearest" });
  }

  return (
    <Spread>
      <SpreadRow
        left={
          <div className="flex flex-col gap-4">
            <ClassPicker view="/journal" />
            {unread !== undefined && (
              <Failure reason={unread} onRetry={() => void query.refetch()} />
            )}
            {unread === undefined && !journal && <Loading />}
            {journal && <JournalTable journal={journal} chosen={learner?.id} onChoose={choose} />}
            <AddLearner
              onAdded={async (id) => {
                await refresh();
                choose(id);
                setSaid("В классе");
              }}
            />
          </div>
        }
        right={
          <div ref={right} className="flex flex-col items-start gap-4">
            {journal && journal.learners.length === 0 && (
              <>
                <Text as="h2" variant="heading">
                  В классе пока никого
                </Text>
                <Text>Впишите имя слева, и здесь появится приглашение.</Text>
              </>
            )}
            {journal && journal.learners.length > 0 && !learner && (
              <ClassMistakes mistakes={journal.mistakes} />
            )}
            {said && <Text role="status">{said}</Text>}
            {learner && (
              <LearnerPanel
                key={learner.id}
                learner={learner}
                onRemove={async () => {
                  const reason = await sendFailure(() =>
                    removeLearner.mutateAsync({ classId: classroom.id, learnerId: learner.id }),
                  );
                  if (reason) return reason;
                  choose(undefined);
                  await refresh();
                  return undefined;
                }}
              />
            )}
          </div>
        }
      />
    </Spread>
  );
}

/** «Журнал» of a class. */
export function Journal() {
  const { classroom } = useClass();
  // Another class starts with the whole class chosen.
  return <ClassJournal key={classroom.id} />;
}
