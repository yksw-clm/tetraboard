<script lang="ts">
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { roomMeta } from "#lib/shell/page-meta.ts";
  import { page } from "$app/state";
  import RoomView from "#lib/room/RoomView.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  let notFound = $state(false);
</script>

{#if !notFound}<PageMeta {...roomMeta(data.shape?.gameId)} />{/if}

{#key page.params.roomId}
  <RoomView
    bind:notFound
    roomId={page.params.roomId ?? ""}
    shape={data.shape}
    initialPlayers={data.players}
  />
{/key}
