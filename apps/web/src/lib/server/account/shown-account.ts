import { SHOWN_ACCOUNT_HEADER } from "#lib/shown-account.ts";
import type { Session } from "./session";

export function accountChanged(request: Request, session: Session | null): boolean {
  if (request.method === "GET" || request.method === "HEAD") return false;
  const shown = request.headers.get(SHOWN_ACCOUNT_HEADER);
  return shown !== null && shown !== (session?.accountId ?? "none");
}
