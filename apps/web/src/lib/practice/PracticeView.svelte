<script lang="ts">
  import { browser } from "$app/env";
  import { goto } from "$app/navigation";
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import { onMount } from "svelte";
  import { gameEntry } from "#lib/games/index.ts";
  import type { GameDefinition, GameTypes } from "@tetraboard/game-core";
  import { gameRules } from "#lib/games/rules.ts";
  import { eventSteps } from "#lib/replay/frames.ts";
  import MoveList from "#lib/replay/MoveList.svelte";
  import { replayMoves } from "#lib/replay/moves.ts";
  import type { LobbyGame } from "#lib/lobby/catalog.ts";
  import type { GameView } from "#lib/room/game-view.ts";
  import type { PracticePlayer } from "#lib/room/presentation.ts";
  import RoomFrame from "#lib/room/RoomFrame.svelte";
  import { practiceName } from "./match";
  import { practiceProgress } from "./progress";
  import { clearPractice } from "./storage";

  let { game, player }: { game: LobbyGame; player: PracticePlayer } = $props();
  const entry = $derived(gameEntry(game.id));
  const Game = $derived(entry?.component);
  let snapshot = $state.raw<RoomSnapshot>();
  let events = $state.raw<readonly unknown[]>([]);
  let definition = $state.raw<GameDefinition<GameTypes>>();
  // 手の一覧（ADR 0061 の決定 7）。再生画面と同じ区切りと書き方で、手が進むたびに作り直す。
  const moves = $derived.by(() => {
    const describe = gameRules(game.id);
    if (!definition || !describe || !snapshot) return undefined;
    try {
      const steps = eventSteps(definition, describe.isAutomaticEvent, {
        events,
        settings: snapshot.settings,
        seatCount: snapshot.seatCount,
      });
      return steps && replayMoves(definition, describe.describeStep, steps);
    } catch {
      return null;
    }
  });
  let error = $state("");
  let serverTime = $state(0);
  let selectionEpoch = $state(0);
  let matchNumber = $state(0);
  let previousMatch = $state.raw<RoomSnapshot>();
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
      // サーバーの出力に CPU 付きの規則を入れないよう、ブラウザでだけ読み込む（ADR 0061 の決定 1）。
      if (!browser) return;
      try {
        const { loadPracticeRules } = await import("./cpu-rules");
        const rules = await loadPracticeRules(game.id);
        if (disposed || leaving) return;
        if (!rules?.cpu) throw new Error("CPU の規則がありません。");
        definition = rules;
        progress = practiceProgress(
          rules,
          game,
          (value, played) => {
            if (snapshot?.version !== value.version) selectionEpoch++;
            serverTime = Date.now();
            snapshot = value;
            events = played;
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
    previousMatch = snapshot;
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

{#snippet record()}
  {#if moves}
    <MoveList {moves} step={moves.length - 1} />
  {:else if moves === null}
    <p class="unavailable">手の一覧を出せません</p>
  {/if}
{/snippet}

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
    {record}
    error={error || (snapshot ? "" : "練習対局を読み込んでいます。")}
    home={() => leave(`/games/${game.id}`)}
    join={() => {}}
    send={(command) => {
      if (command.type === "resign") progress?.resign();
    }}
    practice={{
      player,
      rematch,
      previousMatch,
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

<style>
  .unavailable {
    margin: 0;
    padding: var(--s3);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
</style>
