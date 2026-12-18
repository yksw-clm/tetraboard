<script lang="ts">
  import { page } from "$app/state";
  import { pieces, wood } from "@tetraboard/shogi-ui/assets";
  import FourShogiRoom from "#lib/games/four-shogi/FourShogiRoom.svelte";
</script>

<svelte:head>
  <title>四人将棋 | TetraBoard</title>
  <link rel="preload" as="image" href={wood} />
  <link rel="preload" as="image" href={pieces} />
</svelte:head>
{#key page.params.roomId}
  <FourShogiRoom roomId={page.params.roomId ?? ""} />
{/key}
