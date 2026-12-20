<script lang="ts">
  import { openedByKeyboard } from "@tetraboard/ui/keyboard";
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import ReportSheet from "#lib/report/ReportSheet.svelte";
  import { reportTargets } from "#lib/report/targets.ts";
  import LeaveDialog from "./LeaveDialog.svelte";
  import ResignDialog from "./ResignDialog.svelte";
  import RoomAside from "./RoomAside.svelte";
  import RoomHeader from "./RoomHeader.svelte";
  import RoomStage from "./RoomStage.svelte";
  import RoomStatus from "./RoomStatus.svelte";
  import WaitingPanel from "./WaitingPanel.svelte";
  import ResultSheet from "./ResultSheet.svelte";
  import type { GameView } from "./game-view";
  import type { RoomCommand } from "./connection";
  import { readSeats, matchName, statusText } from "./presentation";

  let {
    roomId,
    view,
    snapshot,
    ready,
    serverTime,
    error,
    home,
    join,
    send,
  }: {
    roomId: string;
    view: GameView;
    snapshot?: RoomSnapshot;
    ready: boolean;
    serverTime: number;
    error: string;
    home: () => void;
    join: (seat: number) => void;
    send: (command: RoomCommand) => void;
  } = $props();
  const { seatCount, cpuOptions, result, seats, board, play } = $derived(view);
  const chairs = $derived(snapshot ? readSeats(snapshot, ready) : []);
  const ownSeat = $derived(snapshot?.yourSeat ?? null);
  const ownChair = $derived(ownSeat === null ? undefined : chairs[ownSeat]);
  const host = $derived(ownChair?.kind === "self" && ownChair.host);
  const allSeated = $derived(
    seatCount > 0 && chairs.length === seatCount && chairs.every((chair) => chair.kind !== "empty"),
  );
  const waiting = $derived(snapshot?.status === "waiting");
  const finished = $derived(snapshot?.status === "finished");
  const myTurn = $derived(ownSeat !== null && !!snapshot?.pendingSeats.includes(ownSeat));
  const ownNote = $derived(ownSeat === null ? undefined : seats.notes[ownSeat]);
  const currentSeat = $derived(snapshot?.pendingSeats[0]);
  const currentChair = $derived(currentSeat === undefined ? undefined : chairs[currentSeat]);
  // 帯に並べるゲームのボタン。あるときは、枠がスマホの帯を高くする（ADR 0037 の決定 5）。
  const statusActions = $derived(
    snapshot?.status === "playing" && play.actions?.length ? play.actions : undefined,
  );
  let resign = $state(false);
  let hideResult = $state(false);
  let resultKeyboard = $state(false);

  const confirmLeave = $derived(
    snapshot?.status === "playing" && ownSeat !== null && ownNote?.kind !== "out",
  );
  let leave = $state(false);
  let reporting = $state(false);

  function leaveFromHeader() {
    if (confirmLeave) leave = true;
    else home();
  }

  function showResult(event: MouseEvent) {
    resultKeyboard = openedByKeyboard(event);
    hideResult = false;
  }
  let copyError = $state(false);
</script>

{#snippet lobby()}
  <WaitingPanel
    roomName={snapshot?.name ?? ""}
    {chairs}
    note={view.waiting.note}
    options={cpuOptions}
    {host}
    seated={ownSeat !== null}
    {ready}
    {join}
    {send}
  />
{/snippet}

{#snippet status()}
  <RoomStatus
    status={statusText({
      error,
      copyError,
      ready,
      snapshotStatus: snapshot?.status,
      allSeated,
      waitingReady: view.waiting.ready,
      cpuAvailable: cpuOptions.length > 0,
      ownOut: ownNote?.kind === "out" ? ownNote : undefined,
      myTurn,
      detail: play.detail,
      currentName: currentChair && matchName(currentChair, cpuOptions),
    })}
    {waiting}
    {ready}
    {allSeated}
    {myTurn}
    actions={statusActions}
    start={waiting && host ? () => send({ type: "start" }) : undefined}
    showResult={finished && hideResult && result ? showResult : undefined}
    resign={snapshot?.status === "playing" && play.allowResign ? () => (resign = true) : undefined}
  />
{/snippet}

<div class="room">
  <RoomHeader
    header={view.header}
    roomName={snapshot?.name}
    {roomId}
    {waiting}
    waitingSubtitle={view.waiting.subtitle}
    layoutClass={board.layoutClass}
    home={leaveFromHeader}
    report={snapshot ? () => (reporting = true) : undefined}
    bind:copyError
  />
  <RoomStage
    {view}
    {chairs}
    {snapshot}
    {serverTime}
    lobby={waiting ? lobby : undefined}
    {status}
    statusActions={statusActions !== undefined}
  />
  <RoomAside />
</div>

{#if reporting && snapshot}
  <ReportSheet {roomId} targets={reportTargets(snapshot)} close={() => (reporting = false)} />
{/if}
{#if leave && confirmLeave}
  <LeaveDialog
    close={() => (leave = false)}
    confirm={() => {
      leave = false;
      home();
    }}
  />
{/if}
{#if resign && play.allowResign && myTurn && !finished}
  <ResignDialog
    {ready}
    close={() => (resign = false)}
    confirm={() => {
      resign = false;
      send({ type: "resign" });
    }}
  />
{/if}
{#if finished && !hideResult && result && snapshot?.outcome}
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
    close={() => (hideResult = true)}
    {home}
  />
{/if}
{@render board.overlay?.()}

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
</style>
