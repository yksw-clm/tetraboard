import { invalidateAll } from "$app/navigation";
import { untrack } from "svelte";
import { createGuestSession } from "#lib/guest-session.ts";
import { lobbyLoadsStarted, startLobbyLoad } from "./lobby-loads";

export function createFavorites(read: () => string[], accountId: () => string | null) {
  const needsGuest = () => accountId() === null;
  const confirmed = new Set(untrack(read));
  let selected = $state.raw(new Set(confirmed));
  const pending = new Set<string>();
  // 保存を確かめた時点で始まっていた読み直しの数。これ以下の読み直しは保存より前の値を持ちうる。
  const confirmedAt = new Map<string, number>();
  let lastAccount = untrack(accountId);
  let guestRequest: Promise<void> | undefined;
  let refreshAfterGuest = false;
  let failed = $state(false);

  $effect(() => {
    if (!needsGuest()) guestRequest = undefined;
  });

  const select = (id: string, value: boolean) => {
    if (selected.has(id) === value) return;
    const next = new Set(selected);
    if (value) next.add(id);
    else next.delete(id);
    selected = next;
  };

  $effect(() => {
    const loaded = new Set(read());
    const account = accountId();
    untrack(() => {
      // 本人が替わったら（ログアウトなど）、前の本人の保存の印は使わない。
      if (account !== lastAccount) confirmedAt.clear();
      lastAccount = account;
      const loads = lobbyLoadsStarted();
      for (const id of new Set([...selected, ...confirmed, ...loaded])) {
        if (pending.has(id)) continue;
        const at = confirmedAt.get(id);
        if (at !== undefined && at >= loads) continue;
        confirmedAt.delete(id);
        const value = loaded.has(id);
        select(id, value);
        if (value) confirmed.add(id);
        else confirmed.delete(id);
      }
    });
  });

  async function createGuest() {
    try {
      const response = await createGuestSession();
      if (!response.ok) throw new Error("guest");
      refreshAfterGuest = true;
    } catch (error) {
      guestRequest = undefined;
      throw error;
    }
  }

  async function save(id: string) {
    pending.add(id);
    try {
      if (needsGuest()) await (guestRequest ??= createGuest());
      while (selected.has(id) !== confirmed.has(id)) {
        const value = selected.has(id);
        const response = await fetch(`/api/account/favorite-games/${encodeURIComponent(id)}`, {
          method: value ? "PUT" : "DELETE",
        });
        if (!response.ok) throw new Error("favorite");
        if (value) confirmed.add(id);
        else confirmed.delete(id);
        confirmedAt.set(id, lobbyLoadsStarted());
        failed = false;
      }
    } catch {
      select(id, confirmed.has(id));
      failed = true;
    } finally {
      pending.delete(id);
      if (refreshAfterGuest && pending.size === 0) {
        refreshAfterGuest = false;
        startLobbyLoad();
        void invalidateAll().catch(console.error);
      }
    }
  }

  return {
    get selected(): ReadonlySet<string> {
      return selected;
    },
    get failed() {
      return failed;
    },
    toggle(id: string) {
      select(id, !selected.has(id));
      if (!pending.has(id)) void save(id);
    },
  };
}
