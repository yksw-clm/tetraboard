import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ locals }) =>
  Response.json(
    { account: locals.session === null ? null : { id: locals.session.accountId } },
    { headers: { "Cache-Control": "no-store" } },
  );
