import { error, redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.admin) error(404, "Not Found");
  redirect(303, "/admin/reports");
};
