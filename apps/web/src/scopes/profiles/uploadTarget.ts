import type { Profile } from "../../../../../libs/contract/src/client/api.schemas.ts";

/**
 * The notebook that an upload from `profile` goes into. A read-only notebook takes no lesson, so it
 * goes into the own notebook of its language.
 */
export function uploadTarget(profile: Profile, own: readonly Profile[]): string {
  const writable = profile.readOnly
    ? own.find((p) => p.language === profile.language && !p.readOnly)
    : undefined;
  return writable?.id ?? profile.id;
}
