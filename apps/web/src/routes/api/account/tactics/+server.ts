import { env } from "cloudflare:workers";
import { error, json } from "@sveltejs/kit";
import { readTactics } from "#lib/server/account/tactics.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ locals, setHeaders }) => {
  setHeaders({ "Cache-Control": "no-store" });
  if (!locals.session) error(401, "ログインが必要です");
  const records = await readTactics(env.DB, locals.session.accountId);
  return json({ used: records.map(({ id }) => id) });
};
