import { env } from "cloudflare:workers";
import { readNotificationSettings } from "#lib/server/notifications/settings.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => ({
  ...(await readNotificationSettings(env.DB, locals.session?.accountId ?? null)),
  vapidPublicKey: env.VAPID_PUBLIC_KEY ?? null,
});
