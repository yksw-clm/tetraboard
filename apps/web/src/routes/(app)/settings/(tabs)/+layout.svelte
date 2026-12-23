<script lang="ts">
  import SettingsTabs from "#lib/settings/SettingsTabs.svelte";
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();
</script>

<main>
  <h1>設定</h1>
  <SettingsTabs />
  {@render children()}
</main>

<style>
  main {
    max-width: var(--app-settings-width);
    margin-inline: auto;
    padding: var(--s5) var(--s4) var(--s8);
  }
  h1 {
    margin: 0 0 var(--s4);
    font-size: var(--fs-lobby-title);
  }
</style>
