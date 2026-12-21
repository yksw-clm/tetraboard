<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 全画面で共有する CSS。
  import "@tetraboard/ui/tokens.css";
  import { onMount } from "svelte";
  import { loadSettings } from "#lib/settings/settings.svelte.ts";
  import { soundPlayer } from "#lib/sound/player.ts";
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();
  onMount(() => {
    loadSettings();
    return soundPlayer.listen();
  });
</script>

{@render children()}
