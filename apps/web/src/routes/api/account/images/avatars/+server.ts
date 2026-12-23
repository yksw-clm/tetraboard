import { avatarKind } from "#lib/images/kinds.ts";
import { uploadImage } from "#lib/server/images/upload.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = (event) => uploadImage(avatarKind, event);
