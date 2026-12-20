import { env } from "cloudflare:workers";
import { startLogin } from "#lib/server/auth/http.ts";
import { loginProviders } from "#lib/server/auth/providers.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ request, params }) =>
  startLogin(
    request,
    loginProviders(env).find(({ id }) => id === params.provider),
  );
