import {
  useListLanguages,
  useProfilesCreateProfile,
  useProfilesListProfiles,
} from "@airepetitor/contract/react-query";
import type { LanguageCode } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { useState } from "react";
import { useNavigate } from "react-router";
import { SignOutButton } from "../auth/index.ts";
import { Button } from "@/components/ui/button.tsx";
import { Banner } from "@/components/kit/banner.tsx";
import { CentredPage } from "@/components/kit/centred-page.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { OFFERED_LANGUAGES } from "@/shared/labels.ts";

/** Creates a Profile for a language the Learner does not study yet. */
export function ChooseLanguage() {
  const navigate = useNavigate();
  const langs = useListLanguages();
  const profiles = useProfilesListProfiles();
  const createProfile = useProfilesCreateProfile();
  const [error, setError] = useState<string | null>(null);
  const list = profiles.data?.status === 200 ? profiles.data.data : undefined;
  // With a notebook or a cabinet already, the top menu is above this page.
  const underMenu =
    list !== undefined && (list.items.length > 0 || list.classes.length > 0 || list.tutor);

  async function choose(code: LanguageCode) {
    setError(null);
    const res = await createProfile.mutateAsync({ data: { language: code } });
    if (res.status === 201) void navigate(`/profiles/${res.data.id}`);
    else setError(res.data.message);
  }

  if (langs.isError || profiles.isError)
    return (
      <CentredPage underMenu={underMenu}>
        <Banner tone="error">Не удалось загрузить список языков. Обновите страницу.</Banner>
      </CentredPage>
    );
  if (!langs.data || !profiles.data)
    return (
      <CentredPage underMenu={underMenu}>
        <Loading />
      </CentredPage>
    );

  // A read-only notebook does not take its language.
  const taken = new Set(list?.items.filter((p) => !p.readOnly).map((p) => p.language));
  const offered = langs.data.data.items;
  const languages = OFFERED_LANGUAGES.flatMap(
    (code) => offered.find((l) => l.code === code && !taken.has(l.code)) ?? [],
  );

  return (
    <CentredPage title="Какой язык вы изучаете?" underMenu={underMenu}>
      <ul className="m-0 flex list-none flex-col items-start gap-2 p-0">
        {languages.map((l) => (
          <li key={l.code}>
            <Button type="button" variant="outline" onClick={() => void choose(l.code)}>
              {l.name}
            </Button>
          </li>
        ))}
      </ul>
      {error && <Banner tone="error">{error}</Banner>}
      <div className="self-start">
        <SignOutButton variant="link" />
      </div>
    </CentredPage>
  );
}
