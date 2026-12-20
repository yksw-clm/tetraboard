<script lang="ts">
  import type { GameView, GameEntry } from "#lib/room/game-view.ts";
  import type { ReplayPosition } from "./frames";
  import ReplayFrame from "./ReplayFrame.svelte";

  let {
    publicId,
    endedAt,
    positions,
    component: Game,
  }: {
    publicId: string;
    endedAt: number;
    positions: readonly ReplayPosition[];
    component: GameEntry["component"];
  } = $props();

  let selected = $state<number>();
  const last = $derived(positions.length - 1);
  const step = $derived(selected ?? last);
  const position = $derived(positions[step]);

  function go(next: number) {
    selected = next;
  }

  function act() {}
</script>

{#snippet frame(view: GameView)}
  {#if position}
    <ReplayFrame {view} {publicId} {endedAt} {position} {step} {last} {go} />
  {/if}
{/snippet}

{#if position}
  <Game
    snapshot={position.snapshot}
    serverTime={position.serverTime}
    ready={false}
    selectionEpoch={0}
    {act}
    children={frame}
  />
{/if}
