import { env } from "cloudflare:workers";
import { readNotificationSettings } from "#lib/server/notifications/settings.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ locals }) =>
  readNotificationSettings(env.DB, locals.session?.accountId ?? null);
