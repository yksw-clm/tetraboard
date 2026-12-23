import { avatarKind } from "#lib/images/kinds.ts";
import { serveImage } from "#lib/server/images/serve.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = (event) => serveImage(avatarKind, event);
