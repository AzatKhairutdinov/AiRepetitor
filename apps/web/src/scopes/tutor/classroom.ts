import { useListLanguages } from "@airepetitor/contract/react-query";
import { useOutletContext } from "react-router";
import type { Classroom } from "../../../../../libs/contract/src/client/api.schemas.ts";

/** The classes of the Tutor, which TutorGate hands to each screen of the cabinet. */
export const useClasses = () => useOutletContext<Classroom[]>();

/** The open class, which ClassLayout hands to its screens. */
export const useClass = () => useOutletContext<{ classroom: Classroom; classes: Classroom[] }>();

/** The Russian name of a language, e.g. «Испанский»; absent while the names are not read. */
export function useLanguageName() {
  const languages = useListLanguages().data?.data.items ?? [];
  return (code: string) => languages.find((l) => l.code === code)?.name;
}
