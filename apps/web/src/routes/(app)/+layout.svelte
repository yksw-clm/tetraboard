<script lang="ts">
  import { afterNavigate, invalidateAll } from "$app/navigation";
  import { accountChangedMessage, provideShownAccount } from "#lib/shown-account.ts";
  import { onMount } from "svelte";
  import { notifyAccount } from "#lib/session-signal.ts";
  import { watchSessionRefresh } from "#lib/session-refresh.ts";
  import { page } from "$app/state";
  import SuspensionNotice from "#lib/suspension/SuspensionNotice.svelte";
  import SuspensionBanner from "#lib/suspension/SuspensionBanner.svelte";
  import AppHeader from "#lib/shell/AppHeader.svelte";
  import type { LayoutProps } from "./$types";
  let { data, children }: LayoutProps = $props();
  const key = $derived(
    `${data.account.state}:${data.account.state === "none" ? "" : data.account.id}`,
  );
  provideShownAccount({
    read: () => (data.account.state === "none" ? "none" : data.account.id),
    changed: async () => {
      await invalidateAll().catch(() => {});
      return accountChangedMessage;
    },
  });
  let refresh: ReturnType<typeof watchSessionRefresh> | undefined;

  onMount(() => {
    if (typeof BroadcastChannel === "undefined") return;
    refresh = watchSessionRefresh(() => key, invalidateAll);
    return refresh.stop;
  });
  $effect(() => notifyAccount(key));
  afterNavigate(() => refresh?.afterNavigate());
</script>

<SuspensionNotice suspension={data.suspension}>
  <AppHeader
    account={data.account}
    bell={data.bell}
    premiumMenu={data.premiumMenu}
    tournaments={data.tournamentsOpen ?? false}
    pathname={page.url.pathname}
  />
  <SuspensionBanner />
  {@render children()}
</SuspensionNotice>
