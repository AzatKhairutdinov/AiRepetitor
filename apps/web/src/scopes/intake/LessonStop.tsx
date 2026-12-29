import type {
  MaterialsAnalyzeAnywayMutationResult,
  MaterialsRetryMaterialMutationResult,
  RetrySourceMutationResult,
  TeamRedoMaterialMutationResult,
} from "@airepetitor/contract/react-query";
import { Banner } from "@/components/kit/banner.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { languageDative } from "@/shared/labels.ts";
import type { Material } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { OFFLINE, UPLOAD_INTERRUPTED } from "./reasons.ts";

/**
 * Sends an action of a lesson, e.g. «Повторить»: the API answers with the Material back in work, or
 * why it cannot. Gives that reason, or null when the action went through.
 */
export async function actionFailure(
  request: () => Promise<
    | MaterialsRetryMaterialMutationResult
    | RetrySourceMutationResult
    | MaterialsAnalyzeAnywayMutationResult
    | TeamRedoMaterialMutationResult
  >,
): Promise<string | null> {
  try {
    const res = await request();
    return res.status === 200 ? null : res.data.message;
  } catch {
    return OFFLINE;
  }
}

interface Props {
  material: Material;
  /** The name of the language of the lesson, e.g. «Испанский»; absent while it is not read. */
  language?: string;
  /** «Всё равно разобрать» waits for the answer. */
  analyzing: boolean;
  onRetry: () => void;
  onAnalyzeAnyway: () => void;
}

/**
 * Why a lesson stopped and the one action that goes on: no lesson of the language in its files with
 * «Всё равно разобрать», or a failure with its reason and «Повторить». Nothing for any other lesson.
 */
export function LessonStop({ material, language, analyzing, onRetry, onAnalyzeAnyway }: Props) {
  return (
    <>
      {material.status === "noLanguage" && (
        <>
          <Text>
            Не нашли здесь ничего по {language ? languageDative(language) : "изучаемому языку"}.
            Конспекта нет, в «Словарь» и «Учебник» ничего не добавили.
          </Text>
          <Button type="button" disabled={analyzing} onClick={onAnalyzeAnyway}>
            Всё равно разобрать
          </Button>
        </>
      )}
      {material.errorReason && <Banner tone="error">{material.errorReason}</Banner>}
      {/* An upload that stopped halfway has no file to retry. */}
      {material.status === "failed" && material.errorReason !== UPLOAD_INTERRUPTED && (
        <Button type="button" onClick={onRetry}>
          Повторить
        </Button>
      )}
    </>
  );
}
