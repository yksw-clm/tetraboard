<script lang="ts">
  import { page } from "$app/state";
  import RoomView from "#lib/room/RoomView.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

{#key page.params.roomId}
  <RoomView roomId={page.params.roomId ?? ""} shape={data.shape} initialPlayers={data.players} />
{/key}
