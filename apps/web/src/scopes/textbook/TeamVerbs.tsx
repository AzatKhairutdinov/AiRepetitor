import { useListLanguages, useTeamListVerbs } from "@airepetitor/contract/react-query";
import { Link } from "react-router";
import type { TeamVerb } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DataTable } from "@/components/kit/data-table.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { ListPage } from "@/components/kit/list-page.tsx";
import { Loading } from "@/components/kit/loading.tsx";

/** Team page: the verbs of «Словарь» that have no full table yet, and what each one lacks. */
export function TeamVerbs() {
  const { data: res, isError } = useTeamListVerbs();
  const languages = useListLanguages().data?.data.items;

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

  return (
    <ListPage
      title="Глаголы без таблицы"
      description="Глаголы из «Словаря», для которых собраны не все формы. Приложение пробует снова после запуска и раз в сутки."
    >
      <DataTable
        columns={[
          {
            key: "language",
            header: "Язык",
            cell: (v: TeamVerb) =>
              languages?.find((l) => l.code === v.language)?.name ?? v.language,
          },
          { key: "verb", header: "Глагол", cell: (v) => v.verb },
          { key: "missing", header: "Чего не хватает", cell: (v) => v.missing },
          {
            key: "triedAt",
            header: "Последняя попытка",
            cell: (v) => new Date(v.triedAt).toLocaleString("ru-RU"),
          },
        ]}
        rows={res.data.items}
        rowKey={(v) => `${v.language} ${v.verb} ${v.missing}`}
        empty="Все таблицы собраны."
      />
    </ListPage>
  );
}
