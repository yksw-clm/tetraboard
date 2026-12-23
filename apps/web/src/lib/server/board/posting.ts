import type { Account } from "#lib/auth.ts";
import type { BoardPosting } from "#lib/board/types.ts";
import type { Session } from "../account/session";

export function boardPagePosting(state: Account["state"], session: Session | null): BoardPosting {
  if (state === "none") return "unauthenticated";
  if (state === "guest") return "login_required";
  return session?.suspension ? "account_suspended" : "open";
}
