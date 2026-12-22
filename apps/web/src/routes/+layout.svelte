<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 全画面で共有する CSS。
  import "@tetraboard/ui/tokens.css";
  import { onMount } from "svelte";
  import { loadSettings } from "#lib/settings/settings.svelte.ts";
  import { soundPlayer } from "#lib/sound/player.ts";
  import { sendUsage } from "#lib/usage/send.ts";
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();
  onMount(() => {
    loadSettings();
    // 画面を開いたことを 1 回だけ送る。画面の中の移動では送らない（ADR 0107）。
    sendUsage({ type: "visit", path: location.pathname });
    return soundPlayer.listen();
  });
</script>

{@render children()}
