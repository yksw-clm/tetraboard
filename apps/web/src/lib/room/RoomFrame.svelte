<script module lang="ts">
  import { lazy } from "#lib/sheet/lazy.ts";

  const resultShareSheet = lazy(() => import("./ResultShareSheet.svelte"));
  const chatSheet = lazy(() => import("#lib/chat/ChatSheet.svelte"));
  const reportSheet = lazy(() => import("#lib/report/ReportSheet.svelte"));
  const settingsSheet = lazy(() => import("./RoomSettingsSheet.svelte"));
  const leaveDialog = lazy(() => import("./LeaveDialog.svelte"));
  const resignDialog = lazy(() => import("./ResignDialog.svelte"));
  const appearanceDialog = lazy(() => import("#lib/appearance/AppearanceDialog.svelte"));
</script>

<script lang="ts">
  import { useSuspensionNotice } from "#lib/suspension/context.ts";
  import { SvelteMap } from "svelte/reactivity";
  import { playerProfile, type PlayerProfile } from "#lib/profile/players.ts";
  import { onMount, tick, untrack, type Snippet } from "svelte";
  import { openedByKeyboard } from "@tetraboard/ui/keyboard";
  import type { ChatMessage, ChatStampId, RoomSnapshot } from "@tetraboard/realtime-api";
  import LazyMount from "#lib/sheet/LazyMount.svelte";
  import ChatPanel from "#lib/chat/ChatPanel.svelte";
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import RulesSheet from "#lib/how-to-play/RulesSheet.svelte";
  import { howToPlay } from "#lib/how-to-play/lazy.ts";
  import ChatToast from "#lib/chat/ChatToast.svelte";
  import { stampText } from "#lib/chat/stamps.ts";
  import {
    readGreeting,
    saveGreeting,
    updateGreeting,
    type GreetingStamp,
    type GreetingState,
  } from "#lib/chat/greeting.ts";
  import { readHiddenSenders, saveHiddenSenders } from "#lib/chat/hidden-senders.ts";
  import { reportTargets, type ReportTarget } from "#lib/report/targets.ts";
  import RoomAside from "./RoomAside.svelte";
  import { appearanceFamilyInfo } from "#lib/appearance/catalog.ts";
  import { appearancePicker } from "#lib/appearance/lazy.ts";
  import { appearanceFamily } from "#lib/appearance/families.ts";
  import { useCurrentAppearance } from "#lib/appearance/current.svelte.ts";
  import RoomHeader from "./RoomHeader.svelte";
  import RoomStage from "./RoomStage.svelte";
  import RatedIntro from "#lib/rated/RatedIntro.svelte";
  import RoomStatus from "./RoomStatus.svelte";
  import { loadSettings, settings } from "#lib/settings/settings.svelte.ts";
  import { pushSupport } from "#lib/push/support.ts";
  import { enableRoomNotice } from "#lib/push/enable-room-notice.ts";
  import { watchRoomNotice } from "./room-notice.ts";
  import { watchArrivalTitle } from "./arrival-title.ts";
  import WaitingPanel from "./WaitingPanel.svelte";
  import ShareSheet from "@tetraboard/ui/ShareSheet";
  import { shareNote, shareText } from "./share";
  import RatingAfterMatch from "#lib/feedback/RatingAfterMatch.svelte";
  import ResultSheet from "./ResultSheet.svelte";
  import type { BadgeProgress } from "#lib/badges/catalog.ts";
  import { badgeNoticeEligible } from "#lib/badges/notice.ts";
  import { resultText } from "#lib/games/shared/result-text.ts";
  import RatedEliminationSheet from "./RatedEliminationSheet.svelte";
  import type { GameView } from "./game-view";
  import type { SettingsChange } from "#lib/games/shared/room-settings.ts";
  import type { RoomCommand, StopReason, UpdateSettingsCommand } from "./connection";
  import {
    readSeats,
    ratedIntroCountdown,
    matchName,
    statusText,
    STOPPED_TEXT,
    remainingTime,
    type PracticePlayer,
  } from "./presentation";
  import { roomSounds, type SoundFrame } from "#lib/sound/events.ts";
  import { clockWarning, type ClockState } from "#lib/sound/clock.ts";
  import { soundPlayer } from "#lib/sound/player.ts";

  const suspensionNotice = useSuspensionNotice();
  let {
    roomId,
    gameId,
    initialPlayers,
    champions,
    view: gameView,
    snapshot,
    matchSaved = false,
    ready,
    serverTime,
    error,
    returnAction,
    closed = false,
    leaving = false,
    stopped,
    openShareOnArrival = false,
    arrivalShared,
    resultClosed,
    resultShown,
    home,
    join,
    send,
    settingsNotice,
    updateSettings,
    messages = [],
    recentChat = [],
    chatError = "",
    chatPlayerId,
    cooldown = false,
    chat,
    stamp,
    practice,
    tutorialBand,
    record,
    loginReturn,
  }: {
    /** PC の右の列の「棋譜」タブの中身。ないときは準備中と出す。 */
    record?: Snippet;
    tutorialBand?: Snippet;
    /** ゲストのとき、ログインしたあとに戻るルームのパス。席について終局したら結果のシートに案内を出す。 */
    loginReturn?: string;
    practice?: {
      player: PracticePlayer;
      rematch: () => void;
      /** もう一局で枠を作り直したか。最初の状態が対局中なら、開始の音を鳴らす。 */
      rematched?: boolean;
      tutorial?: () => void;
      ownOut?: (out: boolean) => void;
    };
    roomId: string;
    gameId?: string;
    initialPlayers?: ReadonlyMap<string, PlayerProfile>;
    /** そのゲームの「前回優勝」の内部 ID（ADR 0215）。 */
    champions?: readonly string[];
    view: GameView;
    snapshot?: RoomSnapshot;
    matchSaved?: boolean;
    ready: boolean;
    serverTime: number;
    error: string;
    /** 指している局へ戻るボタン（ADR 0184）。帯の再開のボタンと同じ場所に出す。 */
    returnAction?: { readonly label: string; readonly onclick: () => void } | undefined;
    closed?: boolean;
    /** 退室やトップへ移る途中か。帯を「退室しています…」にし、退室のボタンを押せなくする（ADR 0162）。 */
    leaving?: boolean;
    /** 接続の数の上限で止まったとき（ADR 0117）。帯に理由とつなぎ直すボタンを出す。 */
    stopped?: { readonly reason: StopReason; readonly reopen: () => void };
    openShareOnArrival?: boolean;
    /** 作った直後のシートを開いたら呼ぶ。呼ぶ側は印を消し、2 度目を開かない。 */
    arrivalShared?: () => void;
    resultClosed?: () => void;
    resultShown?: () => void;
    home: () => void;
    join: (seat: number) => void;
    send: (command: RoomCommand) => void;
    settingsNotice?: SettingsChange & { readyCleared: boolean };
    updateSettings?: (command: UpdateSettingsCommand) => Promise<boolean>;
    messages?: readonly ChatMessage[];
    recentChat?: readonly ChatMessage[];
    chatError?: string;
    chatPlayerId?: string;
    cooldown?: boolean;
    chat?: (text: string) => boolean | Promise<boolean>;
    stamp?: (id: ChatStampId) => boolean | Promise<boolean>;
  } = $props();
  const PLAYERS_RETRY_MS = 5000;
  const view = $derived(
    tutorialBand
      ? {
          ...gameView,
          seats: { ...gameView.seats, clock: undefined },
          cpuOptions: [],
          play: { allowResign: false },
        }
      : gameView,
  );
  const { seatCount, cpuOptions, result, seats, board, play } = $derived(view);
  const fetched = new SvelteMap<string, PlayerProfile>();
  const requested = new Set<string>();
  const players = $derived(new Map([...fetched, ...(initialPlayers ?? [])]));
  // 引けなかった内部 ID は、少し待ってから引き直す。
  let retry = $state(0);
  function failed(batch: string[]) {
    for (const id of batch) requested.delete(id);
    setTimeout(() => retry++, PLAYERS_RETRY_MS);
  }
  $effect(() => {
    void retry;
    const ids = new Set(messages.map(({ playerId }) => playerId));
    for (const occupant of snapshot?.seats ?? []) {
      if (occupant?.kind === "human") ids.add(occupant.playerId);
    }
    for (const { playerId } of recentChat) ids.add(playerId);
    // 練習対局はブラウザの中だけで動き、名前を引く相手がいない。
    if (practice) return;
    const missing = [...ids].filter((id) => !players.has(id) && !requested.has(id));
    for (let i = 0; i < missing.length; i += 16) {
      const batch = missing.slice(i, i + 16);
      for (const id of batch) requested.add(id);
      void fetch(`/api/players?ids=${encodeURIComponent(batch.join(","))}`)
        .then((response) => {
          if (!response.ok) throw new Error("名前を引けませんでした");
          return response.json() as Promise<Record<string, PlayerProfile>>;
        })
        .then((profiles) => {
          for (const [id, profile] of Object.entries(profiles)) fetched.set(id, profile);
          const missed = batch.filter((id) => !(id in profiles));
          if (missed.length > 0) failed(missed);
        })
        .catch(() => failed(batch));
    }
  });
  const chairs = $derived(
    snapshot
      ? readSeats(snapshot, ready || leaving, players, practice?.player, new Set(champions))
      : [],
  );
  const ownSeat = $derived(snapshot?.yourSeat ?? null);
  const ownChair = $derived(ownSeat === null ? undefined : chairs[ownSeat]);
  const host = $derived(ownChair?.kind === "self" && ownChair.host);
  const allSeated = $derived(
    seatCount > 0 && chairs.length === seatCount && chairs.every((chair) => chair.kind !== "empty"),
  );
  const waiting = $derived(snapshot?.status === "waiting");
  // 切れた・止まった・閉じたときは紹介を出さず、つなぎ直しや退出の操作を隠さない。
  const introSeconds = $derived(
    closed || stopped || !ready ? null : ratedIntroCountdown(snapshot, serverTime),
  );
  // 席の決まったルームは準備完了を受けない（ADR 0121 決定 2、ADR 0179）。
  const fixedSeats = $derived(!!(snapshot?.rated || snapshot?.tournament));
  const inviteLabel = $derived(fixedSeats ? "観戦に呼ぶ" : "友達を呼ぶ");
  const statusReady = $derived(waiting && !closed && ownSeat !== null && !fixedSeats);
  const ownReady = $derived(ownSeat !== null && (snapshot?.readySeats.includes(ownSeat) ?? false));
  const canEditSettings = $derived(waiting && host && !fixedSeats && !closed);
  const reviewSettings = $derived(statusReady && !host && !ownReady && !!settingsNotice);
  let editSettings = $state(false);
  let settingsKeyboard = $state(false);
  $effect(() => {
    if (!canEditSettings) editSettings = false;
  });
  const finished = $derived(snapshot?.status === "finished");
  let BadgeNotice = $state<typeof import("#lib/badges/BadgeNotice.svelte").default>();
  let earnedBadges = $state.raw<BadgeProgress[]>([]);
  let badgeNoticeRequested = false;
  const playing = $derived(snapshot?.status === "playing");
  const canReadBadgeNotice = $derived(
    !practice && finished && matchSaved && !!snapshot && badgeNoticeEligible(snapshot),
  );
  $effect(() => {
    if (playing) {
      badgeNoticeRequested = false;
      earnedBadges = [];
    }
    if (!canReadBadgeNotice || badgeNoticeRequested) return;
    badgeNoticeRequested = true;
    const request = new AbortController();
    const component = import("#lib/badges/BadgeNotice.svelte").then(async ({ default: Notice }) => {
      if (request.signal.aborted) return;
      BadgeNotice = Notice;
      await tick();
    });
    const badges = import("#lib/badges/notice-client.ts").then(({ readEarnedBadges }) =>
      request.signal.aborted ? [] : readEarnedBadges(roomId, request.signal),
    );
    void Promise.all([component, badges]).then(
      ([, earned]) => {
        if (!request.signal.aborted) earnedBadges = earned;
      },
      () => request.abort(),
    );
    return () => request.abort();
  });
  const myTurn = $derived(ownSeat !== null && !!snapshot?.pendingSeats.includes(ownSeat));
  const ownNote = $derived(ownSeat === null ? undefined : seats.notes[ownSeat]);
  let greetingState = $state.raw<GreetingState>({ end: false, startSent: false });
  let hiddenSenders = $state<readonly string[]>([]);
  let chatStorageRoom: string | undefined;
  let previousStatus: RoomSnapshot["status"] | undefined;
  let wasPlaying = false;

  function changeGreeting(event: Parameters<typeof updateGreeting>[1]) {
    const next = updateGreeting(greetingState, event);
    if (next.end === greetingState.end && next.startSent === greetingState.startSent) return;
    greetingState = next;
    saveGreeting(roomId, next);
  }

  $effect(() => {
    if (practice) return;
    if (chatStorageRoom !== roomId) {
      chatStorageRoom = roomId;
      greetingState = readGreeting(roomId);
      hiddenSenders = readHiddenSenders(roomId);
      previousStatus = undefined;
      wasPlaying = false;
    }
    if (leaving) {
      wasPlaying = false;
      return;
    }
    if (!snapshot) return;
    const status = snapshot.status;
    const out = ownNote?.kind === "out";
    const ownPlaying = status === "playing" && ownSeat !== null && !out;
    if (wasPlaying && !ownPlaying && ownSeat !== null && (status === "finished" || out)) {
      untrack(() => changeGreeting("finished"));
    } else if (status === "playing" && previousStatus !== undefined && previousStatus !== status) {
      untrack(() => changeGreeting("started"));
    }
    previousStatus = status;
    wasPlaying = ownPlaying;
  });

  const greeting = $derived.by(() => {
    if (!snapshot || practice || ownSeat === null) return;
    const own = snapshot.seats[ownSeat];
    if (own?.kind !== "human") return;
    if (!snapshot.seats.some((seat) => seat?.kind === "human" && seat.playerId !== own.playerId)) {
      return;
    }
    const id: GreetingStamp = greetingState.end ? "greeting_end" : "greeting_start";
    return { stamp: id, sent: !greetingState.end && greetingState.startSent };
  });

  async function sendGreeting(id: GreetingStamp) {
    const sendingRoom = roomId;
    const state = greetingState;
    const sent = await stamp?.(id);
    if (sent && roomId === sendingRoom && greetingState === state) changeGreeting(id);
    return sent;
  }

  function hideSender(playerId: string) {
    if (hiddenSenders.includes(playerId)) return;
    hiddenSenders = [...hiddenSenders, playerId];
    saveHiddenSenders(roomId, hiddenSenders);
    if (toast?.playerId === playerId) dismissToast();
  }

  function unhideSender(playerId: string) {
    hiddenSenders = hiddenSenders.filter((id) => id !== playerId);
    saveHiddenSenders(roomId, hiddenSenders);
  }
  const currentSeat = $derived(snapshot?.pendingSeats[0]);
  const currentChair = $derived(currentSeat === undefined ? undefined : chairs[currentSeat]);
  // 帯に並べるゲームのボタン。帯の高さは変えず、文と 1 行に並べる（ADR 0160）。
  const statusActions = $derived(
    snapshot?.status === "playing" && play.actions?.length ? play.actions : undefined,
  );
  let resign = $state(false);
  let rating: RatingAfterMatch;
  let hideResult = $state(false);
  let resultKeyboard = $state(false);
  const resultOpen = $derived(finished && !hideResult && !!result && !!snapshot?.outcome);
  const eliminationKey = $derived(
    snapshot?.rated && ownSeat !== null ? `rated-elimination:${roomId}:${ownSeat}` : null,
  );
  let eliminationDismissed = $state<string | null>(null);
  $effect(() => {
    if (eliminationKey === null) return;
    try {
      if (sessionStorage.getItem(eliminationKey) === "1") eliminationDismissed = eliminationKey;
    } catch {
      // 保存できない環境でもこの画面では閉じられる。
    }
  });
  function dismissElimination() {
    if (eliminationKey === null) return;
    eliminationDismissed = eliminationKey;
    try {
      sessionStorage.setItem(eliminationKey, "1");
    } catch {
      // 画面内の状態は更新済み。
    }
  }
  const eliminationOpen = $derived(
    eliminationDismissed !== eliminationKey &&
      !practice &&
      !closed &&
      seatCount === 4 &&
      !!snapshot?.rated &&
      snapshot.status === "playing" &&
      ownNote?.kind === "out",
  );
  const eliminationRank = $derived(
    snapshot?.outcome?.placements.find(({ seat }) => seat === ownSeat)?.rank ??
      (ownNote?.kind === "out" ? ownNote.rank : undefined),
  );
  const remainingPlayers = $derived(
    seats.activeCount ?? seatCount - seats.notes.filter((note) => note?.kind === "out").length,
  );
  $effect(() => {
    if (!finished) hideResult = false;
  });

  const confirmLeave = $derived(
    !tutorialBand &&
      snapshot?.status === "playing" &&
      ownSeat !== null &&
      (!!practice || ownNote?.kind !== "out"),
  );
  let leave = $state(false);
  const rulesGame = $derived(lobbyGame(gameId ?? snapshot?.gameId ?? ""));
  let rulesOpen = $state(false);
  let reporting = $state(false);
  let reportInitial = $state<ReportTarget>();
  let chatOpen = $state(false);
  let unread = $state(false);
  let desktop = $state(false);
  let selectedTab = $state(0);
  let toast = $state<ChatMessage>();
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let seenChat: readonly ChatMessage[] | undefined;
  const viewingChat = $derived(desktop ? selectedTab === 0 : chatOpen);

  $effect(() => practice?.ownOut?.(ownNote?.kind === "out"));

  let previousSoundFrame: SoundFrame | undefined;
  let firstSoundSnapshot = true;
  $effect(() => {
    const current: SoundFrame | undefined =
      ready && !closed && snapshot ? { snapshot, moves: view.moves } : undefined;
    if (current) {
      // 練習のもう一局では盤と枠を作り直すので、対局中から始まれば開始の音を鳴らす。
      const sounds =
        firstSoundSnapshot && practice?.rematched
          ? current.snapshot.status === "playing"
            ? (["start"] as const)
            : []
          : roomSounds(previousSoundFrame, current, ready);
      untrack(() => {
        soundPlayer.play(sounds);
        // 盤が出てから残りの音を読み、盤の規則や部品の読み込みと回線を取り合わない。
        soundPlayer.prepareRest();
        howToPlay.preload();
        chatSheet.preload();
        reportSheet.preload();
        leaveDialog.preload();
        resignDialog.preload();
        if (family && appearance?.canSave) {
          appearancePicker.preload();
          appearanceDialog.preload();
        }
      });
      firstSoundSnapshot = false;
    }
    previousSoundFrame = current;
  });

  let clockState: ClockState | undefined;
  let clockBaseline = true;
  let firstClockSnapshot = true;
  let hiddenAt = $state<number>();
  $effect(() => {
    const time = serverTime;
    const current = ready && !closed ? snapshot : undefined;
    const clock = seats.clock;
    const visible = document.visibilityState === "visible";
    const seat = current?.yourSeat;
    const rematch = firstClockSnapshot && !!practice?.rematched;
    const baseline = clockBaseline && !rematch;

    // 表示に戻ったら、次の時刻で時計を読み直す。
    if (!visible || time === hiddenAt || !current) {
      if (!visible) firstClockSnapshot = false;
      clockState = undefined;
      clockBaseline = true;
      soundPlayer.stopClock();
      return;
    }
    const turn =
      current.status === "playing" && seat != null && clock && current.pendingSeats.includes(seat)
        ? { version: current.version, seat, remaining: remainingTime(clock, seat, time) }
        : undefined;
    const warning = clockWarning(clockState, turn, baseline);
    clockState = warning.state;
    clockBaseline = false;
    firstClockSnapshot = false;
    if (warning.stop) soundPlayer.stopClock();
    const { duration } = warning;
    if (duration !== undefined) untrack(() => soundPlayer.play(["clock"], duration));
  });

  const roomNotices = watchRoomNotice();
  const arrivalTitles = watchArrivalTitle();
  const noticeEligible = $derived(host && !practice && !fixedSeats && !closed);
  let canNotify = $state(false);
  let savingNotice = $state(false);
  let noticeToast = $state("");
  let noticeToastTimer: ReturnType<typeof setTimeout> | undefined;

  function updateRoomNotice() {
    roomNotices.update(
      noticeEligible && settings.roomNotice,
      roomId,
      snapshot,
      rulesGame?.name ?? view.header.title,
    );
  }

  function updateArrivalTitle() {
    arrivalTitles.update(ownSeat !== null && !practice && !fixedSeats && !closed, roomId, snapshot);
  }

  $effect(() => {
    updateRoomNotice();
    updateArrivalTitle();
  });

  async function toggleRoomNotice() {
    if (settings.roomNotice) {
      settings.setRoomNotice(false);
      noticeToast = "";
      clearTimeout(noticeToastTimer);
      return;
    }
    const enabling = enableRoomNotice();
    savingNotice = true;
    try {
      const permission = await enabling;
      if (permission === undefined) return;
      noticeToast =
        permission === "granted"
          ? "ほかのタブを見ている間に人が来たら通知します。このタブは閉じないでください。"
          : "ブラウザで通知が止められています。ブラウザの設定で許可してください。";
      clearTimeout(noticeToastTimer);
      noticeToastTimer = setTimeout(() => (noticeToast = ""), 5000);
    } finally {
      savingNotice = false;
    }
  }

  function visibility() {
    updateRoomNotice();
    updateArrivalTitle();
    if (document.visibilityState !== "visible") {
      firstClockSnapshot = false;
      clockBaseline = true;
      clockState = undefined;
      soundPlayer.stopClock();
    } else hiddenAt = serverTime;
  }

  onMount(() => {
    soundPlayer.prepare();
    loadSettings();
    const support = pushSupport();
    canNotify = support === "ok" || support === "denied";
    const media = matchMedia("(min-width: 1024px)");
    document.addEventListener("visibilitychange", visibility);
    const update = () => (desktop = media.matches);
    update();
    media.addEventListener("change", update);
    return () => {
      media.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", visibility);
      soundPlayer.stopClock();
      clearTimeout(toastTimer);
      clearTimeout(noticeToastTimer);
      roomNotices.reset();
      arrivalTitles.reset();
    };
  });

  function dismissToast() {
    clearTimeout(toastTimer);
    toast = undefined;
  }

  function openChat() {
    dismissToast();
    if (desktop) selectedTab = 0;
    else {
      chatOpen = true;
      unread = false;
    }
  }

  $effect(() => {
    if (!ready || viewingChat) dismissToast();
    if (recentChat === seenChat) return;
    seenChat = recentChat;
    if (recentChat.length === 0) {
      dismissToast();
      return;
    }
    const message = recentChat.findLast(
      ({ playerId }) => playerId !== chatPlayerId && !hiddenSenders.includes(playerId),
    );
    if (message === undefined) return;
    if (!chatOpen) unread = true;
    if (ready && !viewingChat) {
      dismissToast();
      toast = message;
      toastTimer = setTimeout(dismissToast, 3000);
    }
  });

  function closeReport() {
    reporting = false;
    reportInitial = undefined;
  }

  async function reportMessage(message: ChatMessage) {
    if (await suspensionNotice?.block("いまは通報できません")) return;
    reportInitial = {
      kind: "chat_message",
      messageId: message.id,
      playerId: message.playerId,
      label: playerProfile(message.playerId, players).name,
      body: message.kind === "text" ? message.text : stampText(message.stamp),
    };
    reporting = true;
  }

  function leaveFromHeader() {
    if (leaving) return;
    if (confirmLeave) leave = true;
    else home();
  }

  function showResult(event: MouseEvent) {
    resultKeyboard = openedByKeyboard(event);
    hideResult = false;
    resultShown?.();
  }
  let shareOpen = $state<"result" | "room" | null>(null);
  function closeShare() {
    shareOpen = null;
  }
  $effect(() => {
    if (shareOpen === "result" && !snapshot?.lastMatch) closeShare();
  });
  let shareUrl = $state("");
  const canInvite = $derived(!practice && !closed && !!snapshot);
  function invite() {
    shareUrl = location.origin + "/rooms/" + roomId;
    shareOpen = snapshot?.lastMatch ? "result" : "room";
  }
  // 作った直後の 1 回だけ、最初のスナップショットが来たら開く（ADR 0075 の決定 2）。
  let arrivalDone = false;
  $effect(() => {
    if (arrivalDone || !openShareOnArrival || !canInvite) return;
    arrivalDone = true;
    untrack(() => {
      invite();
      arrivalShared?.();
    });
  });
  const currentAppearance = useCurrentAppearance();
  const family = $derived(appearanceFamily(gameId ?? snapshot?.gameId ?? ""));
  const appearance = $derived(currentAppearance?.());
  let appearanceOpen = $state(false);
</script>

{#snippet lobby()}
  <WaitingPanel
    roomName={snapshot?.name ?? ""}
    {chairs}
    note={view.waiting.note}
    settings={view.waiting.settings}
    {settingsNotice}
    editSettings={canEditSettings && updateSettings
      ? (event) => {
          settingsKeyboard = openedByKeyboard(event);
          editSettings = true;
        }
      : undefined}
    options={cpuOptions}
    {host}
    seated={ownSeat !== null}
    readySeats={snapshot?.readySeats ?? []}
    {ready}
    {join}
    invite={canInvite ? invite : undefined}
    {inviteLabel}
    toggleNotice={noticeEligible && waiting && canNotify ? toggleRoomNotice : undefined}
    noticeEnabled={settings.roomNotice}
    noticePending={savingNotice}
    {send}
  />
{/snippet}

{#snippet tutorialRecord()}
  <p class="tutorial-record">練習の対局を始めると、ここに手の一覧が出ます</p>
{/snippet}

{#snippet status()}
  {#if tutorialBand}
    {@render tutorialBand()}
  {:else}
    <RoomStatus
      notice={!practice && ready && snapshot?.status === "playing" ? view.notice : undefined}
      status={statusText({
        leaving,
        closed,
        stopped: stopped?.reason,
        error,
        ready,
        snapshotStatus: snapshot?.status,
        spectator: !practice && ownSeat === null,
        allSeated,
        waitingReady: view.waiting.ready,
        reviewSettings,
        ownReady,
        readyCount: snapshot?.readySeats.length ?? 0,
        seatCount,
        startsAt: snapshot?.startsAt ?? null,
        serverTime,
        cpuAvailable: cpuOptions.length > 0,
        ownOut: ownNote?.kind === "out" ? ownNote : undefined,
        myTurn,
        detail: play.detail,
        currentName: currentChair && matchName(currentChair, cpuOptions),
        fixedSeats,
        tournamentAborted: snapshot?.tournament?.aborted,
        replacedByCpu: snapshot?.tournament?.youReplaced,
      })}
      {waiting}
      {ready}
      {ownReady}
      {reviewSettings}
      {myTurn}
      tournamentNext={snapshot?.tournament &&
      (snapshot.tournament.aborted || snapshot.tournament.youReplaced)
        ? `/tournaments/next/${encodeURIComponent(snapshot.tournament.tournamentId)}`
        : undefined}
      actions={statusActions}
      toggleReady={statusReady ? () => send({ type: "ready", ready: !ownReady }) : undefined}
      rematch={finished && hideResult ? practice?.rematch : undefined}
      showResult={finished && hideResult && result ? showResult : undefined}
      resign={snapshot?.status === "playing" && play.allowResign
        ? () => (resign = true)
        : undefined}
      reopen={stopped && !closed
        ? { label: STOPPED_TEXT[stopped.reason].action, onclick: stopped.reopen }
        : returnAction}
    />
  {/if}
{/snippet}

{#snippet chatPanel()}
  <ChatPanel
    {messages}
    {players}
    playerId={chatPlayerId}
    {ready}
    {closed}
    {leaving}
    seated={ownSeat !== null}
    {chatError}
    {cooldown}
    {chat}
    {stamp}
    {greeting}
    {sendGreeting}
    {hiddenSenders}
    {hideSender}
    {unhideSender}
    report={reportMessage}
  />
{/snippet}

<div class="room" style={view.look} class:result-open={resultOpen} class:tutorial={!!tutorialBand}>
  <RoomHeader
    appearance={family && appearance?.canSave
      ? { label: appearanceFamilyInfo[family].title, open: () => (appearanceOpen = true) }
      : undefined}
    header={view.header}
    roomName={practice ? "CPU と練習" : snapshot?.name}
    share={canInvite ? invite : undefined}
    shareAriaLabel={snapshot?.lastMatch ? "共有" : inviteLabel}
    {roomId}
    {waiting}
    waitingSubtitle={view.waiting.subtitle}
    layoutClass={board.layoutClass}
    home={leaveFromHeader}
    homeDisabled={leaving}
    soundMenu
    tutorial={practice?.tutorial}
    rules={rulesGame ? () => (rulesOpen = true) : undefined}
    report={snapshot && !practice
      ? async () => {
          if (!(await suspensionNotice?.block("いまは通報できません"))) reporting = true;
        }
      : undefined}
    chat={!practice && chat ? openChat : undefined}
    {unread}
  />
  <RoomStage
    playerLinks={practice ? undefined : "new-tab"}
    {roomId}
    {view}
    {chairs}
    {snapshot}
    {serverTime}
    lobby={waiting && !closed && introSeconds === null ? lobby : undefined}
    inert={resultOpen || introSeconds !== null}
    {status}
  />
  <RoomAside
    inert={resultOpen || introSeconds !== null}
    hideChat={!!practice}
    hideRoom={!!practice}
    {chatPanel}
    record={tutorialBand ? tutorialRecord : record}
    bind:selected={selectedTab}
  />
  {#if introSeconds !== null && snapshot?.rated}
    <RatedIntro
      gameName={rulesGame?.name ?? view.header.title}
      {chairs}
      order={seats.order}
      ratings={snapshot.rated.seats}
      seconds={introSeconds}
    />
  {/if}
  {#if noticeToast && !resultOpen}
    <div class="notice-toast" role="status">{noticeToast}</div>
  {:else if toast && !resultOpen}
    <ChatToast {players} message={toast} open={openChat} />
  {/if}
  <RatingAfterMatch bind:this={rating} {snapshot} practice={!!practice} />
  {#if resultOpen && result && snapshot?.outcome}
    {@const badgeGame = lobbyGame(snapshot.gameId)}
    {#snippet notice()}
      {#if BadgeNotice && badgeGame && (canReadBadgeNotice || earnedBadges.length)}
        <BadgeNotice gameId={badgeGame.id} badges={earnedBadges} />
      {/if}
    {/snippet}
    <ResultSheet
      playerLinks={practice ? undefined : "new-tab"}
      modal={false}
      {closed}
      keyboard={resultKeyboard}
      outcome={snapshot.outcome}
      notice={practice ? undefined : notice}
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
      tournament={snapshot.tournament}
      rated={snapshot.rated ? { gameId: snapshot.gameId, info: snapshot.rated } : undefined}
      loginHref={!practice && loginReturn && ownSeat !== null
        ? `/login?${new URLSearchParams({ returnTo: loginReturn })}`
        : undefined}
      close={() => {
        hideResult = true;
        rating.resultClosed();
        resultClosed?.();
      }}
    />
  {/if}
</div>

{#if eliminationOpen}
  <RatedEliminationSheet
    gameName={rulesGame?.name ?? view.header.title}
    rank={eliminationRank}
    remaining={remainingPlayers}
    close={dismissElimination}
    {home}
    {leaving}
  />
{/if}

{#if shareOpen && canInvite && snapshot}
  {@const invitation = {
    label: inviteLabel,
    lead: fixedSeats
      ? "URL を送ると、友達がこの対局を観戦できます。"
      : "URL を送ると、友達がこのルームに入れます。",
    url: shareUrl,
    xLabel: fixedSeats ? "X で共有" : undefined,
    text: shareText(view.header.title, !!snapshot.rated, !!snapshot.tournament),
    note: shareNote(snapshot.status, allSeated, fixedSeats),
    close: closeShare,
  }}
  {#if shareOpen === "room"}
    <ShareSheet {...invitation} />
  {:else if snapshot.lastMatch}
    {@const match = snapshot.lastMatch}
    <LazyMount load={resultShareSheet.load} failed={closeShare}>
      {#snippet children({ default: ResultShareSheet })}
        <ResultShareSheet
          {match}
          gameId={snapshot.gameId}
          rated={!!snapshot.rated}
          tournament={!!snapshot.tournament}
          invite={invitation}
        />
      {/snippet}
    </LazyMount>
  {/if}
{/if}

{#if chatOpen}
  <LazyMount load={chatSheet.load} failed={() => (chatOpen = false)}>
    {#snippet children({ default: ChatSheet })}
      <ChatSheet close={() => (chatOpen = false)}>{@render chatPanel()}</ChatSheet>
    {/snippet}
  </LazyMount>
{/if}

{#if rulesOpen && rulesGame}
  <RulesSheet game={rulesGame} close={() => (rulesOpen = false)} tutorial={practice?.tutorial} />
{/if}

{#if reporting && snapshot}
  <LazyMount load={reportSheet.load} failed={closeReport}>
    {#snippet children({ default: ReportSheet })}
      <ReportSheet
        {roomId}
        targets={reportTargets(snapshot, players)}
        initial={reportInitial}
        {hiddenSenders}
        {hideSender}
        close={closeReport}
      />
    {/snippet}
  </LazyMount>
{/if}
{#if editSettings && canEditSettings && snapshot && updateSettings}
  <LazyMount load={settingsSheet.load} failed={() => (editSettings = false)}>
    {#snippet children({ default: RoomSettingsSheet })}
      <RoomSettingsSheet
        snapshot={snapshot!}
        keyboard={settingsKeyboard}
        close={() => (editSettings = false)}
        update={updateSettings!}
      />
    {/snippet}
  </LazyMount>
{/if}
{#if leave && confirmLeave}
  <LazyMount load={leaveDialog.load} failed={() => (leave = false)}>
    {#snippet children({ default: LeaveDialog })}
      <LeaveDialog
        practice={!!practice}
        close={() => (leave = false)}
        confirm={() => {
          leave = false;
          home();
        }}
      />
    {/snippet}
  </LazyMount>
{/if}
{#if resign && play.allowResign && myTurn && !finished}
  <LazyMount load={resignDialog.load} failed={() => (resign = false)}>
    {#snippet children({ default: ResignDialog })}
      <ResignDialog
        {ready}
        close={() => (resign = false)}
        confirm={() => {
          resign = false;
          send({ type: "resign" });
        }}
      />
    {/snippet}
  </LazyMount>
{/if}
{@render board.overlay?.()}

{#if appearanceOpen && family && appearance?.canSave}
  <LazyMount load={appearanceDialog.load} failed={() => (appearanceOpen = false)}>
    {#snippet children({ default: AppearanceDialog })}
      <AppearanceDialog current={appearance} {family} close={() => (appearanceOpen = false)} />
    {/snippet}
  </LazyMount>
{/if}

<style>
  .tutorial {
    --room-status-mobile: 92px;
    --room-status-desktop: 88px;
  }
  .tutorial-record {
    margin: 0;
    padding: var(--s3);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .notice-toast {
    position: fixed;
    inset-block-start: var(--s2);
    inset-inline-start: 50%;
    transform: translateX(-50%);
    z-index: var(--chat-toast-layer);
    width: min(calc(100% - var(--s4)), var(--chat-toast-width));
    padding: var(--s2) var(--s3);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    background: var(--c-surface);
    color: var(--c-text);
    box-shadow: var(--shadow-overlay);
    font-size: var(--fs-label);
  }

  .room {
    display: contents;
    --top-height: 48px;
    --side-width: 300px;
  }
  /*
   * 結果のシートは非モーダルで開き、上のバーだけを押せるように残す（ADR 0057 の決定 4）。
   * 重なりの順は、下からスマホの状態の帯（RoomStage の 2）、幕とシート（5。幕が先に描かれて下になる）、
   * 上のバー（6）。幕の下の盤と右の列は、RoomStage と RoomAside に渡す inert で止める。
   */
  .result-open {
    --dialog-layer: 5;
    --dialog-top: var(--top-height);
  }
  .result-open > :global(header) {
    position: relative;
    z-index: 6;
  }
  @media (min-width: 1024px) and (max-width: 1279px) {
    .room {
      --side-width: 240px;
    }
  }
</style>
