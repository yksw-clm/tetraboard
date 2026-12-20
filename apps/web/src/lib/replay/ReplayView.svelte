<script lang="ts">
  import type { GameDefinition, GameTypes } from "@tetraboard/game-core";
  import type { GameView, GameEntry } from "#lib/room/game-view.ts";
  import { replayPosition, type ReplayStep } from "./frames";
  import type { ReplayRecord } from "./record";
  import ReplayFrame from "./ReplayFrame.svelte";

  let {
    record,
    definition,
    steps,
    start,
    component: Game,
  }: {
    record: ReplayRecord;
    definition: GameDefinition<GameTypes>;
    steps: readonly ReplayStep[];
    /** 開く手。 */
    start: number;
    component: GameEntry["component"];
  } = $props();

  let selected = $state<number>();
  const last = $derived(steps.length - 1);
  const step = $derived(selected ?? start);
  // 画面に出す手の分だけスナップショットを作る。SSR では開く手の 1 つだけになる。
  const position = $derived(steps[step] && replayPosition(definition, record, steps[step], step));

  function go(next: number) {
    selected = next;
  }

  function act() {}
</script>

{#snippet frame(view: GameView)}
  {#if position}
    <ReplayFrame
      {view}
      publicId={record.publicId}
      endedAt={record.endedAt}
      {position}
      {step}
      {last}
      {go}
    />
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
