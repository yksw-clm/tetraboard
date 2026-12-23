<script lang="ts">
  import { page } from "$app/state";
  import SuspensionNotice from "#lib/suspension/SuspensionNotice.svelte";
  import SuspensionBanner from "#lib/suspension/SuspensionBanner.svelte";
  import AppHeader from "#lib/shell/AppHeader.svelte";
  import type { LayoutProps } from "./$types";
  let { data, children }: LayoutProps = $props();
</script>

<SuspensionNotice suspension={data.suspension}>
  <AppHeader
    account={data.account}
    bell={data.bell}
    premiumMenu={data.premiumMenu}
    pathname={page.url.pathname}
  />
  <SuspensionBanner />
  {@render children()}
</SuspensionNotice>
