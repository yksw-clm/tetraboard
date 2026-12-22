import { error } from "@sveltejs/kit";
import { logError } from "@tetraboard/error-log";
import { env } from "cloudflare:workers";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.admin || env.DEPLOY_ENV !== "staging") error(404, "Not Found");
};

export const actions = {
  default: ({ locals }) => {
    if (!locals.admin || env.DEPLOY_ENV !== "staging") error(404, "Not Found");
    logError("test_error", { route: "/admin/test-error" });
    throw new Error("テスト用のエラー（TB-100）");
  },
} satisfies Actions;
