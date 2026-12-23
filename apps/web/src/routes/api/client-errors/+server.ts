import { env } from "cloudflare:workers";
import { clientErrorsResponse } from "#lib/server/client-errors/http.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ request }) =>
  clientErrorsResponse(request, { limiter: env.CLIENT_ERROR_RATE_LIMITER });
