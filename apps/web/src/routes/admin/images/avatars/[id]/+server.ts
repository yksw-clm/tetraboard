import { avatarKind } from "#lib/images/kinds.ts";
import { adminImageResponse } from "#lib/server/admin/images.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ locals, params }) =>
  adminImageResponse(avatarKind, params.id, locals.admin);
