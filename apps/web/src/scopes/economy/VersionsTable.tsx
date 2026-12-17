import type {
  MaterialCost,
  ProcessingFlow,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DataTable } from "@/components/kit/data-table.tsx";
import { StatusBadge } from "@/components/kit/status-badge.tsx";
import { Text } from "@/components/ui/text.tsx";

const FLOWS: Record<ProcessingFlow, string> = {
  digest: "Конспект",
  textbook: "Учебник",
};

type Version = MaterialCost["versions"][number];

const VERSION_COLUMNS = [
  { key: "flow", header: "Поток", cell: (v: Version) => FLOWS[v.flow] },
  { key: "round", header: "Круг правки", align: "right", cell: (v: Version) => v.round },
  { key: "score", header: "Оценка ошибок", align: "right", cell: (v: Version) => v.score },
  { key: "accepted", header: "Принята", cell: (v: Version) => (v.accepted ? "да" : "нет") },
  {
    key: "chosen",
    header: "Выбрана",
    cell: (v: Version) => (v.chosen ? <StatusBadge tone="done">Выбрана</StatusBadge> : ""),
  },
] as const;

/** The versions the Methodologist reviewed for one Material; nothing when it has none. */
export function VersionsTable({ versions }: { versions: readonly Version[] }) {
  if (versions.length === 0) return null;
  return (
    <>
      <Text as="h3" variant="subheading">
        Версии
      </Text>
      <DataTable
        columns={VERSION_COLUMNS}
        rows={versions}
        rowKey={(v) => `${v.flow}-${v.round}`}
        empty="Версий нет."
      />
    </>
  );
}
