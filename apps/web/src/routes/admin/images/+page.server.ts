import { env } from "cloudflare:workers";
import { error, fail } from "@sveltejs/kit";
import { imageSwitch, imageSwitchStates, setImageSwitch } from "#lib/server/images/switch.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.admin) error(404, "Not Found");
  return { imageSwitch: await imageSwitch(env.DB) };
};

export const actions = {
  default: async ({ locals, request }) => {
    if (!locals.admin) error(404, "Not Found");
    const input = (await request.formData()).get("state");
    const state = imageSwitchStates.find((value) => value === input);
    if (!state) return fail(400, { message: "切り替え先を選んでください。" });
    await setImageSwitch(env.DB, state, locals.admin, Date.now());
  },
} satisfies Actions;
