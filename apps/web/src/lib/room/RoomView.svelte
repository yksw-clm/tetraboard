<script lang="ts">
  import { goto } from "$app/navigation";
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import { onMount } from "svelte";
  import { gameEntry } from "#lib/games/index.ts";
  import { connectRoom, type RoomCommand } from "#lib/room/connection.ts";
  import type { GameView } from "./game-view";
  import RoomFrame from "./RoomFrame.svelte";

  let { roomId }: { roomId: string } = $props();
  let snapshot = $state<RoomSnapshot>();
  let ready = $state(false);
  let error = $state("");
  let offset = $state(0);
  let now = $state(0);
  let selectionEpoch = $state(0);
  let connection: ReturnType<typeof connectRoom> | undefined;
  const entry = $derived(snapshot && gameEntry(snapshot.gameId));
  const Game = $derived(entry?.component);
  const serverTime = $derived(now + offset);
  const placeholder: GameView = {
    title: "ルーム",
    subtitle: "",
    headerChips: [],
    eliminations: [],
    waitingSubtitle: "",
    waitingNote: "",
    waitingReady: "",
    startingTime: 0,
    directions: [],
    seatOrder: [],
    seatCount: 4,
    cpuOptions: [],
    allowResign: false,
  };

  onMount(() => {
    const current = connectRoom(roomId, {
      snapshot: (value, skew) => {
        if (snapshot?.version !== value.version) selectionEpoch++;
        now = Date.now();
        offset = skew;
        snapshot = value;
      },
      connected: (value) => {
        ready = value;
        if (!value) selectionEpoch++;
      },
      error: (message) => {
        error = message;
      },
      stale: () => {
        error = "";
        selectionEpoch++;
      },
    });
    connection = current;
    const tick = setInterval(() => (now = Date.now()), 1000);
    return () => {
      clearInterval(tick);
      current.close();
    };
  });

  function act(action: unknown) {
    error = "";
    connection?.act(action);
  }

  function home() {
    void goto("/");
  }

  function join(seat: number) {
    error = "";
    void connection?.join(seat);
  }

  function send(command: RoomCommand) {
    error = "";
    connection?.send(command);
  }
</script>

<svelte:head>
  <title>{entry?.title ?? placeholder.title} | TetraBoard</title>
  {#each entry?.preload ?? [] as href (href)}
    <link rel="preload" as="image" {href} />
  {/each}
</svelte:head>

{#snippet frame(view: GameView)}
  <RoomFrame
    {roomId}
    {view}
    snapshot={entry ? snapshot : undefined}
    {ready}
    {serverTime}
    error={snapshot && !entry ? "このルームのゲームは表示できません。" : error}
    {home}
    {join}
    {send}
  />
{/snippet}

{#if snapshot && Game}
  <Game {snapshot} {ready} {serverTime} {selectionEpoch} {act} children={frame} />
{:else}
  {@render frame(placeholder)}
{/if}
