<script lang="ts">
  import { goto } from "$app/navigation";
  import { openedByKeyboard } from "@tetraboard/ui/keyboard";
  import type { GameView } from "#lib/room/game-view.ts";
  import { matchName, readSeats } from "#lib/room/presentation.ts";
  import ResultSheet from "#lib/room/ResultSheet.svelte";
  import RoomAside from "#lib/room/RoomAside.svelte";
  import RoomHeader from "#lib/room/RoomHeader.svelte";
  import RoomStage from "#lib/room/RoomStage.svelte";
  import type { ReplayPosition } from "./frames";
  import ReplayBar from "./ReplayBar.svelte";

  let {
    publicId,
    endedAt,
    view,
    position,
    step,
    last,
    go,
  }: {
    publicId: string;
    endedAt: number;
    view: GameView;
    position: ReplayPosition;
    step: number;
    last: number;
    go: (step: number) => void;
  } = $props();

  const dateFormat = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const { snapshot, serverTime } = $derived(position);
  const { board, seats, result, cpuOptions } = $derived(view);
  // 再生では接続の印を出さない（終わった対局で、つながりは関係ないため）。
  const chairs = $derived(
    readSeats(snapshot, true).map((chair) =>
      "connected" in chair ? { ...chair, connected: undefined } : chair,
    ),
  );
  const ownSeat = $derived(snapshot.yourSeat);
  const canShowResult = $derived(snapshot.status === "finished" && !!result && !!snapshot.outcome);
  let resultOpen = $state(false);
  let resultKeyboard = $state(false);

  function home() {
    void goto("/");
  }

  function back() {
    if (document.referrer && new URL(document.referrer).origin === location.origin) history.back();
    else home();
  }

  function showResult(event: MouseEvent) {
    resultKeyboard = openedByKeyboard(event);
    resultOpen = true;
  }

  function goToStep(next: number) {
    if (next !== step) resultOpen = false;
    go(next);
  }
</script>

{#snippet backIcon()}
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4m0 0 6-6m-6 6 6 6" /></svg>
{/snippet}

{#snippet status()}
  <ReplayBar {step} {last} go={goToStep} showResult={canShowResult ? showResult : undefined} />
{/snippet}

<div class="room">
  <RoomHeader
    header={view.header}
    roomName={`${dateFormat.format(endedAt)} の対局`}
    roomId={publicId}
    waiting={false}
    waitingSubtitle=""
    layoutClass={board.layoutClass}
    home={back}
    homeLabel="戻る"
    homeIcon={backIcon}
    rightLabel="対局の再生"
    mobileSubtitle="対局の再生"
  />
  <RoomStage {view} {chairs} {snapshot} {serverTime} {status} statusActions={false} />
  <RoomAside />
</div>

{#if resultOpen && canShowResult && result && snapshot.outcome}
  <ResultSheet
    keyboard={resultKeyboard}
    outcome={snapshot.outcome}
    reason={result.reason((seat) => {
      const chair = chairs[seat];
      return chair && matchName(chair, cpuOptions);
    })}
    draw={result.draw}
    notes={result.notes}
    stats={result.stats}
    teams={result.teams}
    {chairs}
    badge={seats.resultBadge ?? seats.badge}
    {ownSeat}
    close={() => (resultOpen = false)}
    {home}
  />
{/if}

<style>
  .room {
    display: contents;
    --top-height: 48px;
    --side-width: 300px;
  }
  @media (min-width: 1024px) and (max-width: 1279px) {
    .room {
      --side-width: 240px;
    }
  }
  svg {
    width: var(--s5);
    height: var(--s5);
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  @media (max-width: 1023px) {
    svg {
      width: var(--s6);
      height: var(--s6);
    }
  }
</style>
