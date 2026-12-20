<script lang="ts">
  import { page } from "$app/state";
  import AppHeader from "#lib/shell/AppHeader.svelte";
  import type { LayoutProps } from "./$types";
  let { data, children }: LayoutProps = $props();
</script>

<AppHeader account={data.account} pathname={page.url.pathname} />
{@render children()}
