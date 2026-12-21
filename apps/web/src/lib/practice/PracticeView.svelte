<script lang="ts">
  import { goto } from "$app/navigation";
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import { onMount } from "svelte";
  import { gameEntry } from "#lib/games/index.ts";
  import { gameRules } from "#lib/games/rules.ts";
  import type { LobbyGame } from "#lib/lobby/catalog.ts";
  import type { GameView } from "#lib/room/game-view.ts";
  import RoomFrame from "#lib/room/RoomFrame.svelte";
  import { practiceName } from "./match";
  import { practiceProgress } from "./progress";
  import { clearPractice } from "./storage";

  let { game, playerName }: { game: LobbyGame; playerName: string } = $props();
  const entry = $derived(gameEntry(game.id));
  const Game = $derived(entry?.component);
  let snapshot = $state.raw<RoomSnapshot>();
  let error = $state("");
  let serverTime = $state(0);
  let selectionEpoch = $state(0);
  let matchNumber = $state(0);
  let leaving = false;
  let progress: ReturnType<typeof practiceProgress> | undefined;
  const placeholder: GameView = $derived({
    header: { title: game.name, subtitle: "", chips: [], icon: entry?.shape.icon },
    waiting: { subtitle: "", note: "", ready: "", startingTime: 0 },
    seats: { order: [], notes: [] },
    seatCount: game.seats,
    cpuOptions: [],
    board: {
      panel: entry?.shape.panel ? emptyPanel : undefined,
      layoutClass: entry?.shape.layoutClass,
    },
    play: { allowResign: false },
  });

  onMount(() => {
    let disposed = false;
    async function load() {
      try {
        const rules = await gameRules(game.id)?.load({ cpu: true });
        if (disposed || leaving) return;
        if (!rules?.cpu) throw new Error("CPU の規則がありません。");
        progress = practiceProgress(
          rules,
          game,
          (value) => {
            if (snapshot?.version !== value.version) selectionEpoch++;
            serverTime = Date.now();
            snapshot = value;
          },
          (notice) => (error = notice),
        );
        await progress.start();
      } catch {
        if (!disposed && !leaving) error = "練習対局を始められませんでした。";
      }
    }
    void load();
    const tick = setInterval(() => (serverTime = Date.now()), 1000);
    return () => {
      disposed = true;
      clearInterval(tick);
      progress?.close();
    };
  });

  function act(action: unknown) {
    if (snapshot) progress?.act(action, snapshot.version);
  }

  function rematch() {
    matchNumber++;
    progress?.rematch();
  }

  function leave(path: string) {
    leaving = true;
    progress?.close();
    clearPractice(game.id);
    void goto(path);
  }
</script>

{#snippet emptyPanel()}{/snippet}

<svelte:head>
  <title>{practiceName}・{game.name} | TetraBoard</title>
  {#each entry?.preload ?? [] as href (href)}
    <link rel="preload" as="image" {href} />
  {/each}
</svelte:head>

{#snippet frame(view: GameView)}
  <RoomFrame
    roomId=""
    {view}
    {snapshot}
    ready={!!snapshot}
    {serverTime}
    error={error || (snapshot ? "" : "練習対局を読み込んでいます。")}
    home={() => leave(`/games/${game.id}`)}
    join={() => {}}
    send={(command) => {
      if (command.type === "resign") progress?.resign();
    }}
    practice={{
      playerName,
      rematch,
      lobby: () => leave("/"),
      ownOut: (out) => progress?.setOwnOut(out),
    }}
  />
{/snippet}

{#if snapshot && Game}
  {#key matchNumber}
    <Game {snapshot} ready {serverTime} {selectionEpoch} {act} children={frame} />
  {/key}
{:else}
  {@render frame(placeholder)}
{/if}
