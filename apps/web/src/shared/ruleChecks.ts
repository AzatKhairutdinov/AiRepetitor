import {
  useProfilesCheckRule,
  useProfilesTakeBackRuleFix,
} from "@airepetitor/contract/react-query";
import type {
  RuleCheckRequest,
  RuleCheckResult,
  RuleTakeBack,
} from "../../../../libs/contract/src/client/api.schemas.ts";

/** What «Здесь ошибка» calls. Each rejects when no answer came. */
export interface RuleChecks {
  /** `ruleId` names the rule on its screen. */
  check: (ruleId: string, note?: string) => Promise<RuleCheckResult>;
  takeBack: (checkId: string) => Promise<RuleTakeBack>;
}

/**
 * «Здесь ошибка» and «Вернуть, как было» of a Profile. After each, also after a lost answer,
 * `reread` reads the screen again: the rule may be fixed.
 */
export function useRuleChecks(
  profileId: string,
  ruleOf: (ruleId: string) => RuleCheckRequest,
  reread: () => Promise<unknown>,
): RuleChecks {
  // No retry: each check that starts counts towards the limit of a day.
  const start = useProfilesCheckRule({ mutation: { retry: false, networkMode: "always" } });
  const undo = useProfilesTakeBackRuleFix({ mutation: { retry: 2, networkMode: "always" } });
  return {
    check: async (ruleId, note) => {
      try {
        const res = await start.mutateAsync({ profileId, data: { ...ruleOf(ruleId), note } });
        if (res.status !== 200) throw new Error(`The check was refused: ${res.status}`);
        return res.data;
      } finally {
        await reread();
      }
    },
    takeBack: async (checkId) => {
      try {
        const res = await undo.mutateAsync({ profileId, checkId });
        if (res.status !== 200) throw new Error(`The take-back was refused: ${res.status}`);
        return res.data;
      } finally {
        await reread();
      }
    },
  };
}
