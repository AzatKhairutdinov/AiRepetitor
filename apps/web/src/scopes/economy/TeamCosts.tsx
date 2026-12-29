import { useTeamListCosts } from "@airepetitor/contract/react-query";
import { Link } from "react-router";
import type {
  MaterialCost,
  ModelRole,
  ModelStep,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table.tsx";
import { Text } from "@/components/ui/text.tsx";
import { DataTable } from "@/components/kit/data-table.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { ListPage } from "@/components/kit/list-page.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Section } from "@/components/kit/section.tsx";
import { VersionsTable } from "./VersionsTable.tsx";

const STEPS: Record<ModelStep, string> = {
  split: "деление на Темы",
  reviewSplit: "проверка деления",
  relevance: "проверка файлов",
  digest: "Конспект",
  update: "новая версия Конспекта",
  revise: "правка Конспекта",
  reviewDigest: "проверка Конспекта",
  reviewUpdate: "проверка новой версии",
  collectWords: "слова урока",
  reviewWords: "проверка слов урока",
  textbookEdit: "правка Учебника",
  reviewTextbookEdit: "проверка правки Учебника",
  chat: "Реплика в Чате",
  transcribe: "расшифровка речи",
  recognizeSpeech: "распознавание речи в Тренажёре",
  vision: "распознавание картинок",
  keyPhrases: "выделение главных фраз",
  moveWords: "перенос слов в «Словарь»",
  sortWords: "раскладка слов по темам",
  verbForms: "формы глаголов",
  partsOfSpeech: "части речи слов",
  verbMeaning: "выбор форм глагола по значению",
  ruleTenses: "времена правил Учебника",
  writeVerbExamples: "примеры спряжения",
  reviewVerbExamples: "проверка примеров спряжения",
  writeHomework: "создание домашки",
  checkHomework: "проверка домашки",
  checkRule: "проверка одного правила",
  checkNorm: "проверка Конспекта по норме",
  translateWord: "перевод слова по нажатию",
  writeRuleTasks: "задания по правилам",
  reviewRuleTasks: "проверка заданий по правилам",
  writeSentences: "новые предложения для слов",
  reviewSentences: "проверка новых предложений",
  judgeAnswer: "проверка ответа в Тренажёре",
  writeReplies: "вопросы собеседника",
  reviewReplies: "проверка вопросов собеседника",
  judgeReply: "проверка ответа собеседнику",
  judgeTranslation: "проверка перевода вслух",
  describeWords: "описания слов для подсказок",
  reviewDescriptions: "проверка описаний слов",
  describePictures: "описания картинок",
  drawPicture: "рисование картинок",
  checkPicture: "проверка картинок",
};

const ROLES: Record<ModelRole, string> = {
  tutor: "Репетитор",
  methodologist: "Методист",
  worker: "worker",
};

const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(4)}`;
const thousands = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

type StepCost = MaterialCost["steps"][number];

const STEP_COLUMNS = [
  { key: "step", header: "Шаг", cell: (s: StepCost) => STEPS[s.step] },
  { key: "role", header: "Кто", cell: (s: StepCost) => ROLES[s.role] },
  { key: "models", header: "Модель", cell: (s: StepCost) => s.models.join(", ") },
  { key: "calls", header: "Вызовов", align: "right", cell: (s: StepCost) => s.calls },
  {
    key: "input",
    header: "Вход",
    align: "right",
    cell: (s: StepCost) => thousands(s.inputTokens),
  },
  {
    key: "output",
    header: "Выход",
    align: "right",
    cell: (s: StepCost) => thousands(s.outputTokens),
  },
  {
    key: "reasoning",
    header: "Из них рассуждения",
    align: "right",
    cell: (s: StepCost) => thousands(s.reasoningTokens),
  },
  {
    key: "audio",
    header: "Минут аудио",
    align: "right",
    cell: (s: StepCost) => (s.audioMinutes ? s.audioMinutes.toFixed(1) : ""),
  },
  { key: "cost", header: "Цена", align: "right", cell: (s: StepCost) => usd(s.costMicroUsd) },
] as const;

function MaterialCosts({ m }: { m: MaterialCost }) {
  return (
    <Section
      title={`${m.title ?? m.materialId} — ${usd(m.costMicroUsd)}`}
      description={new Date(m.createdAt).toLocaleString("ru-RU")}
    >
      <DataTable
        columns={STEP_COLUMNS}
        rows={m.steps}
        rowKey={(s) => `${s.step}-${s.role}`}
        empty="Вызовов моделей не записано."
      />
      <VersionsTable versions={m.versions} />
      {m.calls.length > 0 && (
        <details>
          <summary>Вызовы по одному ({m.calls.length})</summary>
          <Table>
            <TableBody>
              {m.calls.map((c, i) => (
                <TableRow key={i}>
                  <TableCell>{new Date(c.createdAt).toLocaleTimeString("ru-RU")}</TableCell>
                  <TableCell>{STEPS[c.step]}</TableCell>
                  <TableCell>{c.model}</TableCell>
                  <TableCell className="text-right">{thousands(c.inputTokens)}</TableCell>
                  <TableCell className="text-right">{thousands(c.outputTokens)}</TableCell>
                  <TableCell className="text-right">{thousands(c.reasoningTokens)}</TableCell>
                  <TableCell className="text-right">
                    {c.audioMinutes ? c.audioMinutes.toFixed(1) : ""}
                  </TableCell>
                  <TableCell className="text-right">{usd(c.costMicroUsd)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </details>
      )}
    </Section>
  );
}

/** Team page: what the model calls of the latest Materials cost, step by step. */
export function TeamCosts() {
  const { data: res, isError } = useTeamListCosts();

  if (isError || (res && res.status !== 200))
    return (
      <main>
        <EmptyState title="Страница только для команды." action={<Link to="/">На главную</Link>} />
      </main>
    );
  if (!res)
    return (
      <main>
        <Loading />
      </main>
    );

  const items = res.data.items;

  return (
    <ListPage
      title="Цена обработки"
      description={
        <>
          Последние материалы всех учеников. Материалы, обработанные до учёта по вызовам, показывают
          только общую сумму. <Link to="/team/flows">Схемы процессов</Link> ·{" "}
          <Link to="/team/settings">Настройки</Link>
        </>
      }
    >
      {items.length === 0 ? (
        <Text>Материалов пока нет.</Text>
      ) : (
        items.map((m) => <MaterialCosts key={m.materialId} m={m} />)
      )}
    </ListPage>
  );
}
