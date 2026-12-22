import { invalidateAll } from "$app/navigation";
import { untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import { post } from "#lib/room/connection.ts";

export function createFavorites(read: () => string[], needsGuest: () => boolean) {
  const selected = new SvelteSet(untrack(read));
  const confirmed = new Set(selected);
  const pending = new Set<string>();
  let guestRequest: Promise<void> | undefined;
  let refreshAfterGuest = false;
  let failed = $state(false);

  $effect(() => {
    if (!needsGuest()) guestRequest = undefined;
  });

  const select = (id: string, value: boolean) => {
    if (value) selected.add(id);
    else selected.delete(id);
  };

  $effect(() => {
    const loaded = new Set(read());
    untrack(() => {
      for (const id of new Set([...selected, ...confirmed, ...loaded])) {
        if (pending.has(id)) continue;
        const value = loaded.has(id);
        select(id, value);
        if (value) confirmed.add(id);
        else confirmed.delete(id);
      }
    });
  });

  async function createGuest() {
    try {
      const response = await post("/api/session/guest");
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
        failed = false;
      }
    } catch {
      select(id, confirmed.has(id));
      failed = true;
    } finally {
      pending.delete(id);
      if (refreshAfterGuest && pending.size === 0) {
        refreshAfterGuest = false;
        void invalidateAll().catch(console.error);
      }
    }
  }

  return {
    selected,
    get failed() {
      return failed;
    },
    toggle(id: string) {
      select(id, !selected.has(id));
      if (!pending.has(id)) void save(id);
    },
  };
}
