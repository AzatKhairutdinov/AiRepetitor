import { getProfileMaterialsListMaterialsQueryOptions } from "@airepetitor/contract/react-query";
import { useQueries } from "@tanstack/react-query";
import type { MaterialSummary, Profile } from "../../../../libs/contract/src/client/api.schemas.ts";

/** What this device opened last: the language, and the lesson of each language. */
const PROFILE_KEY = "airepetitor.lastProfile";
const lessonKey = (profileId: string) => `airepetitor.lastLesson.${profileId}`;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // Storage blocked by the browser.
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembered: the next visit opens the newest lesson.
  }
}

/** Whether this browser opened a language before: then somebody signed in on it. */
export const openedBefore = () => read(PROFILE_KEY) !== null;

export const rememberProfile = (profileId: string) => write(PROFILE_KEY, profileId);

export const rememberLesson = (profileId: string, lessonId: string) =>
  write(lessonKey(profileId), lessonId);

/** The lesson a language opens with: the last one of this device, else the newest; none without lessons. */
export function lessonToOpen(profileId: string, lessons: MaterialSummary[]): string | undefined {
  const last = read(lessonKey(profileId));
  // The API lists the newest lesson first.
  return (lessons.find((l) => l.id === last) ?? lessons[0])?.id;
}

/**
 * The language the app opens with: the last one of this device; on a new device the language of
 * the newest lesson. Undefined while the lessons that decide it load, or with no language.
 */
export function useStartProfileId(profiles: Profile[]): string | undefined {
  const last = read(PROFILE_KEY);
  const known = profiles.find((p) => p.id === last);
  const compare = !known && profiles.length > 1;
  const lists = useQueries({
    queries: (compare ? profiles : []).map((p) =>
      getProfileMaterialsListMaterialsQueryOptions(p.id),
    ),
  });
  if (!compare) return (known ?? profiles[0])?.id;
  if (lists.some((l) => l.isPending)) return undefined;
  // A list that failed counts as empty: the Learner still gets a language.
  const newest = lists.map((l) =>
    l.data?.status === 200 ? (l.data.data.items[0]?.createdAt ?? "") : "",
  );
  const best = newest.reduce((at, date, i) => (date > newest[at]! ? i : at), 0);
  return profiles[best]!.id;
}

const CLASS_KEY = "airepetitor.lastClass";

/** The class of the cabinet that this device opened last. */
export const lastClass = () => read(CLASS_KEY);

export const rememberClass = (classId: string) => write(CLASS_KEY, classId);

const SIDE_KEY = "airepetitor.lastSide";

/** The side of the app that this device showed last: the cabinet or the notebooks. */
export const lastSide = () => {
  const side = read(SIDE_KEY);
  return side === "tutor" || side === "learner" ? side : undefined;
};

export const rememberSide = (side: "tutor" | "learner") => write(SIDE_KEY, side);
