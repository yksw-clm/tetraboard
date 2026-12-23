import { env } from "cloudflare:workers";
import { error, fail } from "@sveltejs/kit";
import { boardSwitch, boardSwitchStates, setBoardSwitch } from "#lib/server/board/settings.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.admin) error(404, "Not Found");
  return { boardSwitch: await boardSwitch(env.DB) };
};

export const actions = {
  default: async ({ locals, request }) => {
    if (!locals.admin) error(404, "Not Found");
    const input = (await request.formData()).get("state");
    const state = boardSwitchStates.find((value) => value === input);
    if (!state) return fail(400, { message: "切り替え先を選んでください。" });
    await setBoardSwitch(env.DB, state, locals.admin, Date.now());
  },
} satisfies Actions;
