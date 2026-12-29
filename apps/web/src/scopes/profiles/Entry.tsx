import { getGetOnboardingQueryKey, useSaveOnboarding } from "@airepetitor/contract/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import type {
  LanguageCode,
  Material,
  Onboarding,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { useUploadFiles } from "../intake/index.ts";
import { FilesStep } from "./FilesStep.tsx";
import { LanguageStep } from "./LanguageStep.tsx";
import { WaitStep } from "./WaitStep.tsx";

/** `returned`: the person came back to the page, so the lesson says where the steps go on. */
type View = { step: "lang" } | { step: "first" } | { step: "wait"; returned: boolean };

/** Where the saved step leads a person who opens the page. */
function startView(saved: Onboarding | null): View {
  if (!saved?.language || saved.step === "lang") return { step: "lang" };
  // With a lesson in the record, the lesson says whether its files were all sent.
  return saved.materialId ? { step: "wait", returned: true } : { step: "first" };
}

/**
 * The first steps of a new Learner: the language, the files of the first lesson and the wait for it.
 * The account keeps the step, so a closed page opens on it again.
 */
export function Entry({ saved }: { saved: Onboarding | null }) {
  const [view, setView] = useState(() => startView(saved));
  const [language, setLanguage] = useState<LanguageCode | undefined>(saved?.language);
  const [materialId, setMaterialId] = useState(saved?.materialId);
  // Here, not in the files step: «Назад» keeps the picked files.
  const upload = useUploadFiles();
  const saveOnboarding = useSaveOnboarding({ mutation: { retry: 2 } });
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  /** Saves the step on the account; throws when it did not. */
  async function save(data: Onboarding) {
    let res = await saveOnboarding.mutateAsync({ data });
    // The lesson of the record was removed elsewhere: the step is saved without it.
    if (res.status === 404 && data.materialId) {
      setMaterialId(undefined);
      res = await saveOnboarding.mutateAsync({
        data: { step: data.step, language: data.language },
      });
    }
    if (res.status !== 200) throw new Error(res.data.message);
    queryClient.setQueryData(getGetOnboardingQueryKey(), res);
  }
  /**
   * Saves a step the person has reached already. A failure stops nothing: the next visit starts one
   * step earlier and finds its way by the lesson.
   */
  const keep = (data: Onboarding) => save(data).catch(() => undefined);

  async function chooseLanguage(code: LanguageCode) {
    // Saved before the next step: there the language gets its profile, and the step must be known.
    await save({ step: "first", language: code, materialId });
    setLanguage(code);
    setView({ step: "first" });
  }

  function openLesson(material: Material) {
    void navigate(`/profiles/${material.profileId}/materials/${material.id}`, { replace: true });
    void keep({ step: "finished", language, materialId: material.id });
  }

  if (view.step === "lang" || !language)
    return <LanguageStep saved={language} onContinue={chooseLanguage} />;
  if (view.step === "wait" && materialId)
    return (
      <WaitStep
        materialId={materialId}
        returned={view.returned}
        onFiles={() => setView({ step: "first" })}
        onLesson={openLesson}
      />
    );
  return (
    <FilesStep
      upload={upload}
      language={language}
      materialId={materialId}
      onBack={() => {
        setView({ step: "lang" });
        void keep({ step: "lang", language, materialId });
      }}
      onMaterial={(id) => {
        setMaterialId(id);
        return keep({ step: "first", language, materialId: id });
      }}
      onSent={(id) => {
        setMaterialId(id);
        setView({ step: "wait", returned: false });
        void keep({ step: "wait", language, materialId: id });
      }}
    />
  );
}
