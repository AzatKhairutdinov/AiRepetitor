import { useProfilesListProfiles } from "@airepetitor/contract/react-query";
import { Link, Navigate } from "react-router";

/** No Profiles → choose a language; one → straight into it; several → pick one. */
export function ChooseProfile() {
  const { data: res, isError } = useProfilesListProfiles();

  if (isError || (res && res.status !== 200))
    return <main role="alert">Не удалось загрузить профили. Обновите страницу.</main>;
  if (!res) return <main>Загрузка…</main>;

  const profiles = res.data.items;
  if (profiles.length === 0) return <Navigate to="/languages" replace />;
  if (profiles.length === 1) return <Navigate to={`/profiles/${profiles[0]!.id}`} replace />;

  return (
    <main>
      <h1>Выберите язык</h1>
      <ul>
        {profiles.map((p) => (
          <li key={p.id}>
            <Link to={`/profiles/${p.id}`}>{p.name}</Link>
          </li>
        ))}
      </ul>
      <Link to="/languages">Добавить язык</Link>
    </main>
  );
}
