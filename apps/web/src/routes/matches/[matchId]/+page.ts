import { gameRules } from "#lib/games/rules.ts";
import type { PageLoad } from "./$types";

export const load: PageLoad = async ({ data }) => {
  const rules = gameRules(data.gameId);
  try {
    return { record: data, rules, definition: await rules?.load() };
  } catch {
    return { record: data, rules, definition: undefined };
  }
};
