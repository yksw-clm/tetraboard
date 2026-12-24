<script lang="ts">
  import type { AdvantageAccess } from "#lib/advantage/access.ts";
  import { onMount } from "svelte";
  import { replayMoves, type DescribeStep } from "./moves";
  import type { GameDefinition, GameTypes } from "@tetraboard/game-core";
  import type { GameView, GameEntry } from "#lib/room/game-view.ts";
  import { replayPosition, type ReplayStep } from "./frames";
  import type { ReplayRecord } from "./record";
  import ReplayFrame from "./ReplayFrame.svelte";

  let {
    record,
    advantageAccess,
    definition,
    steps,
    describeStep,
    start,
    component: Game,
  }: {
    record: ReplayRecord;
    advantageAccess: AdvantageAccess;
    definition: GameDefinition<GameTypes>;
    steps: readonly ReplayStep[];
    describeStep: DescribeStep;
    /** 開く手。 */
    start: number;
    component: GameEntry["component"];
  } = $props();

  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });
  const advantage = $derived(
    advantageAccess === "hidden" ? undefined : { access: advantageAccess, steps },
  );
  const moves = $derived(mounted ? replayMoves(definition, describeStep, steps) : undefined);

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
      profiles={record.profiles}
      {view}
      publicId={record.publicId}
      endedAt={record.endedAt}
      rated={record.rated}
      showClock={record.origin === "room"}
      {position}
      {step}
      {last}
      {go}
      {moves}
      {advantage}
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
