import { profilesGetTextbook } from "@airepetitor/contract/client";
import { useEffect, useState } from "react";
import type { Textbook } from "../../../../libs/contract/src/client/api.schemas.ts";
import { useProfile } from "./ProfileLayout.tsx";
import { TextbookView } from "./TextbookView.tsx";

/** The «Учебник» tab of the Profile: every Entry open. */
export function TextbookScreen() {
  const { profile } = useProfile();
  const [textbook, setTextbook] = useState<Textbook | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setTextbook(null);
    setFailed(false);
    profilesGetTextbook(profile.id)
      .then((res) => (res.status === 200 ? setTextbook(res.data) : setFailed(true)))
      .catch(() => setFailed(true));
  }, [profile.id]);

  if (failed) return <main role="alert">Не удалось открыть Учебник. Обновите страницу.</main>;
  if (!textbook) return <main>Загрузка…</main>;

  return (
    <main style={{ flex: "1 1 20rem", minWidth: 0 }}>
      <TextbookView textbook={textbook} serbian={profile.language === "sr"} />
    </main>
  );
}
