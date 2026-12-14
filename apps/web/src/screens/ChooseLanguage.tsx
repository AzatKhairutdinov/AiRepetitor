import {
  useListLanguages,
  useProfilesCreateProfile,
  useProfilesListProfiles,
} from "@airepetitor/contract/react-query";
import type { LanguageCode } from "../../../../libs/contract/src/client/api.schemas.ts";
import { useState } from "react";
import { useNavigate } from "react-router";

/** Creates a Profile for a language the Learner does not study yet. */
export function ChooseLanguage() {
  const navigate = useNavigate();
  const langs = useListLanguages();
  const profiles = useProfilesListProfiles();
  const createProfile = useProfilesCreateProfile();
  const [error, setError] = useState<string | null>(null);

  async function choose(code: LanguageCode) {
    setError(null);
    const res = await createProfile.mutateAsync({ data: { language: code } });
    if (res.status === 201) void navigate(`/profiles/${res.data.id}`);
    else setError(res.data.message);
  }

  if (langs.isError || profiles.isError)
    return <main>Не удалось загрузить список языков. Обновите страницу.</main>;
  if (!langs.data || !profiles.data) return <main>Загрузка…</main>;

  const taken = new Set(
    profiles.data.status === 200 ? profiles.data.data.items.map((p) => p.language) : [],
  );
  const languages = langs.data.data.items.filter((l) => !taken.has(l.code));

  return (
    <main>
      <h1>Какой язык вы изучаете?</h1>
      <ul>
        {languages.map((l) => (
          <li key={l.code}>
            <button type="button" onClick={() => void choose(l.code)}>
              {l.name}
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
