<script lang="ts">
  import { provideShogiLook, shogiLook } from "@tetraboard/shogi-ui/look";
  import type { Appearance } from "#lib/appearance/catalog.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { roomMeta } from "#lib/shell/page-meta.ts";
  import { page } from "$app/state";
  import SuspensionNotice from "#lib/suspension/SuspensionNotice.svelte";
  import RoomView from "#lib/room/RoomView.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  let appearance = $state<Appearance>();
  const look = () => shogiLook((appearance ?? data.appearance).shogi);
  provideShogiLook(look);
  let notFound = $state(false);
</script>

{#if !notFound}<PageMeta {...roomMeta(data.shape?.gameId)} />{/if}

{#key page.params.roomId}
  <SuspensionNotice suspension={data.suspension}>
    <RoomView
      bind:notFound
      roomId={page.params.roomId ?? ""}
      shape={data.shape}
      initialPlayers={data.players}
    />
  </SuspensionNotice>
{/key}
