import { getContext, setContext } from "svelte";

export const SHOWN_ACCOUNT_HEADER = "X-TetraBoard-Account";
export const ACCOUNT_CHANGED = "account_changed";
export const accountChangedMessage =
  "ほかの画面でアカウントが替わりました。表示を新しくしたので、確かめてからもう一度お試しください。";
export const roomAccountChangedMessage =
  "ほかの画面でアカウントが替わりました。ページを読み込み直してからお試しください。";

const key = Symbol();
type ShownAccount = { read: () => string | undefined; changed: () => Promise<string> };

export function provideShownAccount(account: ShownAccount): void {
  setContext(key, account);
}

export function useShownAccount() {
  const account = getContext<ShownAccount | undefined>(key);
  return {
    headers(): Record<string, string> {
      const value = account?.read();
      return value === undefined ? {} : { [SHOWN_ACCOUNT_HEADER]: value };
    },
    changed: account?.changed ?? (async () => accountChangedMessage),
  };
}

export async function isAccountChanged(response: Response): Promise<boolean> {
  if (response.status !== 409) return false;
  try {
    const body = (await response.clone().json()) as { error?: { code?: string } } | null;
    return body?.error?.code === ACCOUNT_CHANGED;
  } catch {
    return false;
  }
}
