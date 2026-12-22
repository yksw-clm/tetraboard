<script lang="ts">
  import type { PlayerProfile } from "#lib/profile/players.ts";
  // oxlint-disable-next-line import/no-unassigned-import -- 帯の高さの値を読み込む。
  import "#lib/room/layout.css";
  import { tick } from "svelte";
  import { goto } from "$app/navigation";
  import { openedByKeyboard } from "@tetraboard/ui/keyboard";
  import type { GameView } from "#lib/room/game-view.ts";
  import { matchName, readSeats } from "#lib/room/presentation.ts";
  import ResultSheet from "#lib/room/ResultSheet.svelte";
  import RoomAside from "#lib/room/RoomAside.svelte";
  import RoomHeader from "#lib/room/RoomHeader.svelte";
  import RoomStage from "#lib/room/RoomStage.svelte";
  import type { ReplayPosition } from "./frames";
  import type { MoveLabel } from "./moves";
  import MoveList from "./MoveList.svelte";
  import ReplayBar from "./ReplayBar.svelte";

  let {
    publicId,
    endedAt,
    showClock = true,
    view,
    position,
    profiles,
    step,
    last,
    go,
    moves,
  }: {
    publicId: string;
    endedAt: number;
    showClock?: boolean;
    view: GameView;
    profiles?: ReadonlyMap<string, PlayerProfile>;
    position: ReplayPosition;
    step: number;
    last: number;
    go: (step: number) => void;
    moves?: readonly MoveLabel[] | null;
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
  const stageView = $derived(showClock ? view : { ...view, seats: { ...seats, clock: undefined } });
  // 再生では接続の印を出さない（終わった対局で、つながりは関係ないため）。
  const chairs = $derived(
    readSeats(snapshot, true, profiles).map((chair) =>
      "connected" in chair ? { ...chair, connected: undefined } : chair,
    ),
  );
  const ownSeat = $derived(snapshot.yourSeat);
  const canShowResult = $derived(snapshot.status === "finished" && !!result && !!snapshot.outcome);
  let resultOpen = $state(false);
  let resultKeyboard = $state(false);
  const listId = $props.id();
  let listOpen = $state(false);
  let listButton = $state<HTMLButtonElement>();
  let popup = $state<HTMLElement>();

  async function toggleList(event: MouseEvent) {
    listOpen = !listOpen;
    if (listOpen && openedByKeyboard(event)) {
      await tick();
      popup
        ?.querySelector<HTMLButtonElement>('[aria-current="step"]')
        ?.focus({ preventScroll: true });
    }
  }

  function closeOnOutsidePress(event: PointerEvent) {
    if (!listOpen || !(event.target instanceof Node)) return;
    // 帯の操作（進む・戻る・つまみ・手数）では閉じない。今の手の行が付いて動く（ADR 0053）。
    if (popup?.contains(event.target)) return;
    if (event.target instanceof Element && event.target.closest("[data-replay-bar]")) return;
    listOpen = false;
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (!listOpen || event.key !== "Escape" || !popup?.clientHeight) return;
    event.preventDefault();
    listOpen = false;
    listButton?.focus();
  }

  function home() {
    void goto("/");
  }

  function back() {
    if (document.referrer && new URL(document.referrer).origin === location.origin) history.back();
    else home();
  }

  function showResult(event: MouseEvent) {
    listOpen = false;
    resultKeyboard = openedByKeyboard(event);
    resultOpen = true;
  }

  function goToStep(next: number) {
    if (next !== step) resultOpen = false;
    go(next);
  }
  let copied = $state(false);
  async function copyReplayUrl() {
    try {
      await navigator.clipboard.writeText(location.href);
      copied = true;
    } catch {
      // 再生画面ではコピーに成功したときだけ表示を変える。
    }
  }
</script>

{#snippet backIcon()}
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4m0 0 6-6m-6 6 6 6" /></svg>
{/snippet}

{#snippet status()}
  <ReplayBar
    {step}
    {last}
    go={goToStep}
    showResult={canShowResult ? showResult : undefined}
    {listOpen}
    {toggleList}
    {listId}
    bind:listButton
  />
{/snippet}

<svelte:window onpointerdown={closeOnOutsidePress} onkeydown={closeOnEscape} />

{#snippet record()}
  {#if moves}
    <MoveList {moves} {step} go={goToStep} />
  {:else if moves === null}
    <p class="unavailable">手の一覧を出せません</p>
  {/if}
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
    share={copyReplayUrl}
    shareLabel={copied ? "コピーしました" : "共有"}
    shareIconPath={copied ? "m5 12 4 4L19 6" : undefined}
    shareAriaLabel={copied ? "URL をコピーしました" : "共有"}
    rightLabel="対局の再生"
    mobileSubtitle="対局の再生"
  />
  <RoomStage
    playerLinks="same-tab"
    view={stageView}
    {chairs}
    {snapshot}
    {serverTime}
    {status}
    statusActions={false}
  />
  <RoomAside {record} selected={1} />
  <section
    class="move-popup"
    id={listId}
    aria-label="手の一覧"
    hidden={!listOpen}
    bind:this={popup}
  >
    {#if listOpen}{@render record()}{/if}
  </section>
</div>

{#if resultOpen && canShowResult && result && snapshot.outcome}
  <ResultSheet
    playerLinks="same-tab"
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
  />
{/if}

<style>
  .room {
    display: contents;
    --top-height: 48px;
    --side-width: 300px;
  }
  .move-popup {
    display: none;
  }
  .unavailable {
    margin: 0;
    padding: var(--s3);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  @media (max-width: 1023px) {
    .move-popup:not([hidden]) {
      display: block;
      position: fixed;
      z-index: 3;
      right: var(--s2);
      bottom: calc(var(--room-status-mobile) + var(--s2));
      width: 216px;
      height: min(336px, 56vh);
      overflow: auto;
      border: var(--bw) solid var(--c-border);
      border-radius: var(--r-panel);
      background: var(--c-surface);
      box-shadow: var(--shadow-overlay);
    }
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
