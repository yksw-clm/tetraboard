import { gameRules } from "#lib/games/rules.ts";
import type { PageLoad } from "./$types";

export const load: PageLoad = async ({ data }) => {
  const { advantageAccess, ...record } = data;
  const rules = gameRules(record.gameId);
  try {
    return { record, advantageAccess, rules, definition: await rules?.load() };
  } catch {
    return { record, advantageAccess, rules, definition: undefined };
  }
};
