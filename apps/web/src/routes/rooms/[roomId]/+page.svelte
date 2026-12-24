<script lang="ts">
  import { untrack } from "svelte";
  import { provideShogiLook, shogiLook } from "@tetraboard/shogi-ui/look";
  import {
    createCurrentAppearance,
    provideCurrentAppearance,
  } from "#lib/appearance/current.svelte.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { roomMeta } from "#lib/shell/page-meta.ts";
  import { page } from "$app/state";
  import SuspensionNotice from "#lib/suspension/SuspensionNotice.svelte";
  import RoomView from "#lib/room/RoomView.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  // 1 度だけ作り、data を読み直したときは選んだ組を残して合わせる。
  const current = createCurrentAppearance(untrack(() => data));
  $effect.pre(() => current.sync(data));
  provideCurrentAppearance(() => current);
  const look = () => shogiLook(current.appearance.shogi);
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
      champions={data.champions}
      guest={data.guest}
    />
  </SuspensionNotice>
{/key}
