<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 全画面で共有する CSS。
  import "@tetraboard/ui/tokens.css";
  import favicon from "#lib/assets/favicon.svg";
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
</svelte:head>

{@render children()}
