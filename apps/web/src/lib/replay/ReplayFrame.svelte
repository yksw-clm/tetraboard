<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import type { PlayerProfile } from "#lib/profile/players.ts";
  // oxlint-disable-next-line import/no-unassigned-import -- 帯の高さの値を読み込む。
  import "#lib/room/layout.css";
  import AdvantagePanel from "#lib/advantage/AdvantagePanel.svelte";
  import { createAdvantage } from "#lib/advantage/calculation.ts";
  import type { AdvantageAccess } from "#lib/advantage/access.ts";
  import { MediaQuery } from "svelte/reactivity";
  import { onMount, tick } from "svelte";
  import { goto } from "$app/navigation";
  import { openedByKeyboard } from "@tetraboard/ui/keyboard";
  import type { GameView } from "#lib/room/game-view.ts";
  import { matchName, readSeats } from "#lib/room/presentation.ts";
  import ResultSheet from "#lib/room/ResultSheet.svelte";
  import { resultText } from "#lib/games/shared/result-text.ts";
  import RoomAside from "#lib/room/RoomAside.svelte";
  import { appearanceFamilyInfo } from "#lib/appearance/catalog.ts";
  import { appearancePicker } from "#lib/appearance/lazy.ts";
  import AppearanceDialog from "#lib/appearance/AppearanceDialog.svelte";
  import { appearanceFamily } from "#lib/appearance/families.ts";
  import { useCurrentAppearance } from "#lib/appearance/current.svelte.ts";
  import RatedMark from "@tetraboard/ui/RatedMark";
  import type { ReplayRated } from "./record";
  import RoomHeader from "#lib/room/RoomHeader.svelte";
  import RoomStage from "#lib/room/RoomStage.svelte";
  import type { ReplayPosition, ReplayStep } from "./frames";
  import type { MoveLabel } from "./moves";
  import MoveList from "./MoveList.svelte";
  import ReplayBar from "./ReplayBar.svelte";

  let {
    publicId,
    endedAt,
    rated = null,
    showClock = true,
    view,
    position,
    profiles,
    step,
    last,
    go,
    moves,
    advantage,
  }: {
    publicId: string;
    endedAt: number;
    rated?: ReplayRated | null;
    showClock?: boolean;
    view: GameView;
    profiles?: ReadonlyMap<string, PlayerProfile>;
    position: ReplayPosition;
    step: number;
    last: number;
    go: (step: number) => void;
    moves?: readonly MoveLabel[] | null;
    advantage?: { access: AdvantageAccess; steps: readonly ReplayStep[] };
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
  const gameId = $derived(snapshot.gameId);
  const playGame = $derived(ownSeat === null ? lobbyGame(gameId) : undefined);
  const canShowResult = $derived(snapshot.status === "finished" && !!result && !!snapshot.outcome);
  let resultOpen = $state(false);
  let resultKeyboard = $state(false);
  const listId = $props.id();
  const graphId = `${listId}-advantage`;
  let listOpen = $state(false);
  let listButton = $state<HTMLButtonElement>();
  let popup = $state<HTMLElement>();

  const desktop = new MediaQuery("min-width: 1024px");
  const graphTab = 2;
  let asideTab = $state(1);
  let graphOpen = $state(false);
  let graphButton = $state<HTMLButtonElement>();
  let graphPopup = $state<HTMLElement>();
  const calculation = createAdvantage();

  $effect(() => {
    if (advantage?.access !== "graph" || !(graphOpen || (desktop.current && asideTab === graphTab)))
      return;
    const { steps } = advantage;
    calculation.open(() => ({ gameId, key: publicId, states: steps.map(({ state }) => state) }));
  });

  async function toggleGraph(event: MouseEvent) {
    graphOpen = !graphOpen;
    if (!graphOpen) return;
    listOpen = false;
    if (openedByKeyboard(event)) {
      await tick();
      if (graphOpen && graphPopup) {
        const target = graphPopup.querySelector<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]',
        );
        (target ?? graphPopup).focus({ preventScroll: true });
      }
    }
  }

  async function toggleList(event: MouseEvent) {
    listOpen = !listOpen;
    if (listOpen) graphOpen = false;
    if (listOpen && openedByKeyboard(event)) {
      await tick();
      popup
        ?.querySelector<HTMLButtonElement>('[aria-current="step"]')
        ?.focus({ preventScroll: true });
    }
  }

  function closeOnOutsidePress(event: PointerEvent) {
    if ((!listOpen && !graphOpen) || !(event.target instanceof Node)) return;
    // 帯の操作（進む・戻る・つまみ・手数）では閉じない。今の手の行が付いて動く（ADR 0053）。
    if (popup?.contains(event.target) || graphPopup?.contains(event.target)) return;
    if (event.target instanceof Element && event.target.closest("[data-replay-bar]")) return;
    listOpen = false;
    graphOpen = false;
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (event.defaultPrevented || event.key !== "Escape") return;
    if (graphOpen && graphPopup?.clientHeight) {
      event.preventDefault();
      graphOpen = false;
      graphButton?.focus();
    } else if (listOpen && popup?.clientHeight) {
      event.preventDefault();
      listOpen = false;
      listButton?.focus();
    }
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
    graphOpen = false;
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
  const currentAppearance = useCurrentAppearance();
  const family = $derived(appearanceFamily(gameId));
  const appearance = $derived(currentAppearance?.());
  let appearanceOpen = $state(false);
  onMount(() => {
    if (family && appearance?.canSave) appearancePicker.preload();
  });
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
    {graphId}
    {graphOpen}
    toggleGraph={advantage ? toggleGraph : undefined}
    bind:graphButton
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

{#snippet graphPanel(compact: boolean)}
  {#if advantage}
    <AdvantagePanel
      access={advantage.access}
      points={$calculation.points}
      failed={$calculation.failed}
      {step}
      {last}
      go={goToStep}
      {compact}
    />
  {/if}
{/snippet}

{#snippet graphTabPanel()}
  {#if asideTab === graphTab}{@render graphPanel(false)}{/if}
{/snippet}

{#snippet marks()}<RatedMark />{/snippet}

<div class="room" class:play={!!playGame} style={view.look} class:graph-open={graphOpen}>
  <RoomHeader
    appearance={family && appearance?.canSave
      ? { label: appearanceFamilyInfo[family].title, open: () => (appearanceOpen = true) }
      : undefined}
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
    marks={rated ? marks : undefined}
  />
  {#if playGame}
    <section class="play-bar" aria-label="このゲームを遊ぶ">
      <span class="lead">{playGame.name}は登録なしですぐ遊べます。</span>
      <span class="lead short">登録なしですぐ遊べます。</span>
      <Button size="small" variant="primary" href={"/games/" + gameId}>
        {playGame.name}を遊ぶ
      </Button>
    </section>
  {/if}
  <RoomStage playerLinks="same-tab" view={stageView} {chairs} {snapshot} {serverTime} {status} />
  <RoomAside
    {record}
    bind:selected={asideTab}
    afterRecord={advantage ? { label: "形勢", panel: graphTabPanel } : undefined}
  />
  {#if advantage}
    <section
      class="graph-popup"
      id={graphId}
      aria-label="形勢"
      tabindex="-1"
      hidden={!graphOpen}
      bind:this={graphPopup}
    >
      {#if graphOpen}{@render graphPanel(true)}{/if}
    </section>
  {/if}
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
    replayRated={rated ?? undefined}
    playerLinks="same-tab"
    keyboard={resultKeyboard}
    outcome={snapshot.outcome}
    reason={resultText(
      result.summary,
      (seat) => {
        const chair = chairs[seat];
        return chair && matchName(chair, cpuOptions);
      },
      ownSeat,
    )}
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

{#if appearanceOpen && family && appearance?.canSave}
  <AppearanceDialog current={appearance} {family} close={() => (appearanceOpen = false)} />
{/if}

<style>
  .room {
    display: contents;
    --top-height: 48px;
    --side-width: 300px;
  }
  .room.play {
    --play-h: 44px;
    --top-height: calc(48px + var(--play-h));
  }
  .room.play > :global(header) {
    --top-height: 48px;
    margin-bottom: var(--play-h);
  }
  .play-bar {
    position: fixed;
    inset: 48px 0 auto;
    height: var(--play-h);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--s3);
    background: var(--c-surface);
    border-bottom: var(--bw) solid var(--c-border);
    white-space: nowrap;
    container-type: inline-size;
  }
  .lead {
    font-size: var(--fs-note);
  }
  .short {
    display: none;
  }
  /* 狭い幅ではゲーム名を説明から外し、ボタンの名前は省かない。 */
  @container (max-width: 560px) {
    .lead {
      display: none;
    }
    .short {
      display: inline;
    }
  }
  @container (max-width: 340px) {
    .short {
      display: none;
    }
  }
  .move-popup,
  .graph-popup {
    display: none;
  }
  .unavailable {
    margin: 0;
    padding: var(--s3);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  @media (max-width: 1023px) {
    .graph-open > :global(main) {
      align-content: start;
    }
    .graph-popup:not([hidden]) {
      display: block;
      position: fixed;
      z-index: 3;
      left: var(--s2);
      right: var(--s2);
      bottom: calc(var(--room-status-mobile) + var(--s2));
      border: var(--bw) solid var(--c-border);
      border-radius: var(--r-panel);
      background: var(--c-surface);
      box-shadow: var(--shadow-overlay);
    }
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
