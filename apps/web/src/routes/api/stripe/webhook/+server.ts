import { env } from "cloudflare:workers";
import { handleStripeWebhook } from "#lib/server/premium/webhook.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ request }) => handleStripeWebhook({ request, env });
