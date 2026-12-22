import { getContext, setContext } from "svelte";
import type { Suspension } from "./options";

const key = Symbol();

export const suspensionFeedbackHref = "/feedback?kind=suspension";
export const deletionBlocked = "利用を止めている間は退会できません。";

type SuspensionNotice = {
  readonly current: Suspension | null;
  show: (title?: string) => void;
  block: (title?: string) => Promise<boolean>;
  rejected: (title?: string) => void;
};

export function setSuspensionNotice(notice: SuspensionNotice) {
  setContext(key, notice);
}

export function useSuspensionNotice() {
  return getContext<SuspensionNotice | undefined>(key);
}

export async function isSuspensionResponse(response: Response) {
  if (response.status !== 403 && response.status !== 409) return false;
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as {
    error?: { code?: string };
  } | null;
  return body?.error?.code === "account_suspended";
}
