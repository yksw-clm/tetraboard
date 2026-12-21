<script lang="ts">
  import { page } from "$app/state";
  import AppFooter from "#lib/shell/AppFooter.svelte";
  import AppHeader from "#lib/shell/AppHeader.svelte";
  import type { LayoutProps } from "./$types";
  let { data, children }: LayoutProps = $props();
</script>

<div class="app">
  <AppHeader account={data.account} pathname={page.url.pathname} />
  <div class="content">{@render children()}</div>
  <AppFooter />
</div>

<style>
  .app {
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
  }
  .content {
    flex: 1;
    min-width: 0;
  }
</style>
