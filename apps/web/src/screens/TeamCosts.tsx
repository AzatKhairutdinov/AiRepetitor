import { teamListCosts } from "@airepetitor/contract/client";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import type {
  MaterialCost,
  ModelRole,
  ModelStep,
} from "../../../../libs/contract/src/client/api.schemas.ts";

const STEPS: Record<ModelStep, string> = {
  split: "деление на Темы",
  reviewSplit: "проверка деления",
  digest: "Конспект",
  update: "новая версия Конспекта",
  revise: "правка Конспекта",
  reviewDigest: "проверка Конспекта",
  reviewUpdate: "проверка новой версии",
  textbookEdit: "правка Учебника",
  reviewTextbookEdit: "проверка правки Учебника",
  chat: "Реплика в Чате",
  transcribe: "расшифровка речи",
  vision: "распознавание картинок",
};

const ROLES: Record<ModelRole, string> = {
  tutor: "Репетитор",
  methodologist: "Методист",
  worker: "worker",
};

const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(4)}`;
const thousands = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const cell = { padding: "2px 8px", textAlign: "right" } as const;

function MaterialCosts({ m }: { m: MaterialCost }) {
  return (
    <section>
      <h2>
        {m.title ?? m.materialId} — {usd(m.costMicroUsd)}
      </h2>
      <p>{new Date(m.createdAt).toLocaleString("ru-RU")}</p>
      {m.steps.length === 0 ? (
        <p>Вызовов моделей не записано.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Шаг</th>
              <th style={{ textAlign: "left" }}>Кто</th>
              <th style={{ textAlign: "left" }}>Модель</th>
              <th style={cell}>Вызовов</th>
              <th style={cell}>Вход</th>
              <th style={cell}>Выход</th>
              <th style={cell}>Из них рассуждения</th>
              <th style={cell}>Минут аудио</th>
              <th style={cell}>Цена</th>
            </tr>
          </thead>
          <tbody>
            {m.steps.map((s) => (
              <tr key={`${s.step}-${s.role}`}>
                <td>{STEPS[s.step]}</td>
                <td>{ROLES[s.role]}</td>
                <td>{s.models.join(", ")}</td>
                <td style={cell}>{s.calls}</td>
                <td style={cell}>{thousands(s.inputTokens)}</td>
                <td style={cell}>{thousands(s.outputTokens)}</td>
                <td style={cell}>{thousands(s.reasoningTokens)}</td>
                <td style={cell}>{s.audioMinutes ? s.audioMinutes.toFixed(1) : ""}</td>
                <td style={cell}>{usd(s.costMicroUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {m.calls.length > 0 && (
        <details>
          <summary>Вызовы по одному ({m.calls.length})</summary>
          <table>
            <tbody>
              {m.calls.map((c, i) => (
                <tr key={i}>
                  <td>{new Date(c.createdAt).toLocaleTimeString("ru-RU")}</td>
                  <td>{STEPS[c.step]}</td>
                  <td>{c.model}</td>
                  <td style={cell}>{thousands(c.inputTokens)}</td>
                  <td style={cell}>{thousands(c.outputTokens)}</td>
                  <td style={cell}>{thousands(c.reasoningTokens)}</td>
                  <td style={cell}>{c.audioMinutes ? c.audioMinutes.toFixed(1) : ""}</td>
                  <td style={cell}>{usd(c.costMicroUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}

/** Team page: what the model calls of the latest Materials cost, step by step. */
export function TeamCosts() {
  const [items, setItems] = useState<MaterialCost[] | null>(null);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    teamListCosts()
      .then((res) => (res.status === 200 ? setItems(res.data.items) : setDenied(true)))
      .catch(() => setDenied(true));
  }, []);

  if (denied)
    return (
      <main>
        Страница только для команды. <Link to="/">На главную</Link>
      </main>
    );
  if (!items) return <main>Загрузка…</main>;

  return (
    <main>
      <h1>Цена обработки</h1>
      <p>
        Последние материалы всех учеников. Материалы, обработанные до учёта по вызовам, показывают
        только общую сумму. <Link to="/team/flows">Схемы процессов</Link> ·{" "}
        <Link to="/team/settings">Настройки</Link>
      </p>
      {items.length === 0 ? (
        <p>Материалов пока нет.</p>
      ) : (
        items.map((m) => <MaterialCosts key={m.materialId} m={m} />)
      )}
    </main>
  );
}
