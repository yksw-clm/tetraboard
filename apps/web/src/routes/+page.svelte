<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { post } from "#lib/room/connection.ts";
  import type { CreateRoomResponse } from "#lib/room-api.ts";
  import type { FourReversiSettings } from "@tetraboard/four-reversi";
  import type { FourShogiSettings } from "@tetraboard/four-shogi";
  let busy = $state(false);
  let hydrated = $state(false);
  onMount(() => {
    hydrated = true;
  });
  let error = $state("");
  const reversiSettings = {
    mode: "singles",
    timeControl: { mainMs: 300000, byoyomiMs: 30000 },
  } satisfies FourReversiSettings;
  const shogiSettings = {
    ...reversiSettings,
    threePlayerAttackProhibited: true,
  } satisfies FourShogiSettings;
  async function create(gameId: string, settings: FourShogiSettings | FourReversiSettings) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      const guest = await post("/api/session/guest");
      if (!guest.ok) throw new Error("guest");
      const response = await post("/api/rooms", { gameId, settings });
      if (!response.ok) throw new Error("create");
      const { roomId } = (await response.json()) as CreateRoomResponse;
      await goto(`/rooms/${roomId}`);
    } catch {
      error = "ルームを作れませんでした。";
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>TetraBoard</title></svelte:head>
<main>
  <h1>TetraBoard</h1>
  <Button
    variant="primary"
    disabled={busy || !hydrated}
    onclick={() => create("four-shogi", shogiSettings)}
  >
    四人将棋のルームを作る
  </Button>
  <Button
    variant="primary"
    disabled={busy || !hydrated}
    onclick={() => create("four-reversi", reversiSettings)}
  >
    四人リバーシのルームを作る
  </Button>
  {#if error}<p role="alert">{error}</p>{/if}
</main>

<style>
  main {
    padding: var(--s6);
  }
</style>
