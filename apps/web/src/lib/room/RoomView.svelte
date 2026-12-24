<script lang="ts">
  import { provideShownAccount, roomAccountChangedMessage } from "#lib/shown-account.ts";
  import { playingRoomHref } from "#lib/room/playing-elsewhere.ts";
  import { useSuspensionNotice } from "#lib/suspension/context.ts";
  import type { PlayerProfile } from "#lib/profile/players.ts";
  import { goto, invalidateAll, preloadData } from "$app/navigation";
  import {
    CHAT_INTERVAL_MS,
    type ChatMessage,
    type ChatStampId,
    type RoomSnapshot,
  } from "@tetraboard/realtime-api";
  import { onMount } from "svelte";
  import { useShogiLook } from "@tetraboard/shogi-ui/look";
  import { gameEntry, gamePreload } from "#lib/games/index.ts";
  import { takeArrivalShare } from "./arrival-share";
  import ErrorPage from "#lib/shell/ErrorPage.svelte";
  import { takeArrivalNotice } from "#lib/room/arrival-notice.ts";
  import { connectRoom, type RoomCommand, type StopReason } from "#lib/room/connection.ts";
  import { forgetLeftRoom, rememberLeftRoom } from "#lib/lobby/open-rooms.ts";
  import { createSnapshotPacer } from "./snapshot-pacer.ts";
  import type { GameView } from "./game-view";
  import { settingsChange, type SettingsChange } from "#lib/games/shared/room-settings.ts";
  import type { UpdateSettingsCommand } from "./connection";
  import { shownSeatAccount } from "./presentation";
  import RoomFrame from "./RoomFrame.svelte";

  const suspensionNotice = useSuspensionNotice();
  let {
    roomId,
    shape = null,
    initialPlayers,
    champions,
    guest = false,
    notFound = $bindable(false),
  }: {
    roomId: string;
    shape?: Pick<RoomSnapshot, "gameId" | "seatCount"> | null;
    initialPlayers?: ReadonlyMap<string, PlayerProfile>;
    champions?: readonly string[];
    /** ログインしていない人か。結果のシートにログインの案内を出す（ADR 0029）。 */
    guest?: boolean;
    /**
     * 接続のあとでルームがないと分かったか。真のときは 404 の画面（ErrorPage）が title を持つので、
     * ページの側は PageMeta を出さない（title をどちらか 1 つにする。ADR 0076）。
     */
    notFound?: boolean;
  } = $props();
  let snapshot = $state.raw<RoomSnapshot>();
  provideShownAccount({
    read: () => shownSeatAccount(snapshot),
    changed: async () => roomAccountChangedMessage,
  });
  let settingsNotice = $state<SettingsChange & { readyCleared: boolean }>();
  let finishedSnapshot = $state.raw<RoomSnapshot>();
  let resultDismissed = false;
  // 結果を出している間に保存が済んだら、棋譜の ID だけは今の状態から渡す（ADR 0198 決定 3）。
  const displayedSnapshot = $derived(
    finishedSnapshot &&
      finishedSnapshot.lastMatch?.publicId == null &&
      snapshot?.lastMatch?.publicId != null
      ? { ...finishedSnapshot, lastMatch: snapshot.lastMatch }
      : (finishedSnapshot ?? snapshot),
  );
  let ready = $state(false);
  let closed = $state(false);
  let stopped = $state<StopReason>();
  let openShareOnArrival = $state(false);
  let error = $state("");
  let playingRoomId = $state<string>();
  let messages = $state<ChatMessage[]>([]);
  let chatError = $state("");
  let recentChat = $state<readonly ChatMessage[]>([]);
  let cooldown = $state(false);
  let cooldownTimer: ReturnType<typeof setTimeout> | undefined;
  let chatPlayerId = $state<string>();
  let offset = $state(0);
  let now = $state(0);
  let selectionEpoch = $state(0);
  let connectionEpoch = $state(0);
  /** 退室やトップへ移る途中。画面を止め、帯を「退室しています…」にする（ADR 0162）。 */
  let leaving = $state(false);
  let mounted = false;
  let connection: ReturnType<typeof connectRoom> | undefined;
  const gameId = $derived(snapshot?.gameId ?? shape?.gameId);
  const look = useShogiLook();
  const entry = $derived(gameId === undefined ? undefined : gameEntry(gameId));
  const Game = $derived(entry?.component);
  const serverTime = $derived(now + offset);
  const placeholder: GameView = $derived({
    header: {
      title: entry?.shape.title ?? "ルーム",
      subtitle: "",
      chips: [],
      icon: entry?.shape.icon,
    },
    waiting: { settings: [], subtitle: "", note: "", ready: "", startingTime: 0 },
    seats: { order: [], notes: [] },
    seatCount: entry ? (shape?.seatCount ?? entry.shape.seatCount) : 4,
    moves: null,
    cpuOptions: [],
    board: {
      panel: (entry?.shape.panel ?? true) ? emptyPanel : undefined,
      layoutClass: entry?.shape.layoutClass,
    },
    play: { allowResign: false },
  });

  onMount(() => {
    mounted = true;
    notFound = false;
    openShareOnArrival = takeArrivalShare(roomId);
    playingRoomId = undefined;
    error = takeArrivalNotice(roomId) ?? "";
    const events = {
      snapshot: (value, skew) => {
        if (snapshot?.version !== value.version) selectionEpoch++;
        now = Date.now();
        offset = skew;
        if (value.status === "finished") {
          if (snapshot?.status !== "finished") resultDismissed = false;
          if (
            !resultDismissed &&
            value.outcome &&
            gameEntry(value.gameId) &&
            (!finishedSnapshot || finishedSnapshot === snapshot)
          )
            finishedSnapshot = value;
        }
        const ownSeat = value.yourSeat;
        const ownOccupant = ownSeat === null ? null : value.seats[ownSeat];
        const isHost = ownOccupant?.kind === "human" && ownOccupant.playerId === value.hostId;
        if (value.status !== "waiting" || isHost) {
          settingsNotice = undefined;
        } else if (snapshot?.status === "waiting") {
          const change = settingsChange(value.gameId, snapshot.settings, value.settings);
          if (change) {
            settingsNotice = {
              ...change,
              readyCleared:
                ownSeat !== null &&
                snapshot.yourSeat === ownSeat &&
                snapshot.readySeats.includes(ownSeat),
            };
          }
        }
        snapshot = value;
        if (value.yourSeat !== null) forgetLeftRoom(roomId);
        const seat = value.yourSeat === null ? null : value.seats[value.yourSeat];
        if (seat?.kind === "human") chatPlayerId = seat.playerId;
      },
      connected: (value) => {
        ready = value;
        if (!value) pacer.reset();
        if (!value) {
          selectionEpoch++;
          connectionEpoch++;
        }
      },
      error: (message, returnRoomId) => {
        error = message;
        playingRoomId = returnRoomId;
      },
      chat: (incoming, replace) => {
        messages = (replace ? [...incoming] : [...messages, ...incoming]).slice(-100);
        recentChat = replace ? [] : incoming;
      },
      chatError: (message) => {
        chatError = message;
      },
      notFound: () => {
        notFound = true;
        if (roomId) void invalidateAll().catch(() => {});
      },
      closed: () => {
        closed = true;
        if (roomId) void invalidateAll().catch(() => {});
      },
      stopped: (reason) => {
        stopped = reason;
      },
      suspended: () => suspensionNotice?.rejected(),
      ratedAborted: () => {
        if (snapshot && snapshot.yourSeat !== null) {
          void goto(`/games/${snapshot.gameId}?rated=1&again=1`, { replace: true }).catch(() => {
            error = "ゲームのページへ移れませんでした。";
          });
        }
      },
      stale: () => {
        playingRoomId = undefined;
        error = "";
        selectionEpoch++;
      },
    } satisfies Parameters<typeof connectRoom>[1];
    const pacer = createSnapshotPacer(events.snapshot);
    const current = connectRoom(roomId, { ...events, snapshot: pacer.push });
    connection = current;
    const tick = setInterval(() => (now = Date.now()), 1000);
    return () => {
      mounted = false;
      clearInterval(tick);
      clearTimeout(cooldownTimer);
      pacer.reset();
      current.close();
    };
  });

  async function sendChat(sendMessage: () => boolean | undefined): Promise<boolean> {
    if (cooldown || (await suspensionNotice?.block("いまはチャットを送れません"))) return false;
    if (cooldown || !sendMessage()) return false;
    chatError = "";
    cooldown = true;
    cooldownTimer = setTimeout(() => (cooldown = false), CHAT_INTERVAL_MS);
    return true;
  }

  function act(action: unknown) {
    playingRoomId = undefined;
    error = "";
    connection?.act(action);
  }

  async function home() {
    if (leaving) return;
    leaving = true;
    playingRoomId = undefined;
    error = "";
    try {
      if (snapshot?.yourSeat == null) {
        // 観戦者は送るものがない。接続を閉じて画面を止め、そのまま移る。
        connection?.close();
        await goto("/");
        return;
      }
      // 退室の返事を待つ間に、トップの中身を先に読んでおく（ADR 0162）。
      void preloadData("/").catch(() => {});
      const left = await connection?.leave();
      if (!mounted) return;
      if (left) {
        rememberLeftRoom(roomId);
        await goto("/");
      } else error = "退室できませんでした。";
    } finally {
      if (mounted) leaving = false;
    }
  }

  async function join(seat: number) {
    if (await suspensionNotice?.block()) return;
    playingRoomId = undefined;
    error = "";
    void connection?.join(seat);
  }

  function send(command: RoomCommand) {
    playingRoomId = undefined;
    error = "";
    if (connection?.send(command) && command.type === "ready" && command.ready)
      settingsNotice = undefined;
  }
</script>

{#snippet emptyPanel()}{/snippet}

<svelte:head>
  {#each gamePreload(gameId, look) as href (href)}
    <link rel="preload" as="image" {href} />
  {/each}
</svelte:head>

{#snippet frame(view: GameView)}
  <RoomFrame
    {initialPlayers}
    {champions}
    loginReturn={guest ? `/rooms/${roomId}` : undefined}
    {gameId}
    {roomId}
    {view}
    snapshot={entry ? displayedSnapshot : undefined}
    matchSaved={!!finishedSnapshot &&
      ((finishedSnapshot.rated ?? finishedSnapshot.tournament)?.saved ??
        snapshot?.status !== "finished")}
    resultClosed={() => {
      resultDismissed = true;
      finishedSnapshot = undefined;
    }}
    resultShown={() => {
      if (snapshot?.status === "finished") {
        resultDismissed = false;
        finishedSnapshot = snapshot;
      }
    }}
    ready={ready && !leaving}
    {leaving}
    {closed}
    stopped={stopped && {
      reason: stopped,
      reopen: () => {
        stopped = undefined;
        connection?.reopen();
      },
    }}
    {openShareOnArrival}
    arrivalShared={() => (openShareOnArrival = false)}
    {serverTime}
    returnAction={playingRoomId === undefined
      ? undefined
      : { label: "対局へ戻る", onclick: () => void goto(playingRoomHref(playingRoomId!)) }}
    error={snapshot && !entry ? "このルームのゲームは表示できません。" : error}
    {home}
    {messages}
    {recentChat}
    {chatError}
    {chatPlayerId}
    {cooldown}
    chat={(text) => sendChat(() => connection?.chat(text))}
    stamp={(id: ChatStampId) => sendChat(() => connection?.stamp(id))}
    {join}
    {send}
    settingsNotice={displayedSnapshot?.status === "waiting" ? settingsNotice : undefined}
    updateSettings={(command: UpdateSettingsCommand) =>
      connection?.updateSettings(command) ?? Promise.resolve(false)}
  />
{/snippet}

{#if notFound}
  <ErrorPage status={404} roomNotFound />
{:else if displayedSnapshot && Game}
  <Game
    snapshot={displayedSnapshot}
    ready={ready && !leaving}
    {serverTime}
    {selectionEpoch}
    {connectionEpoch}
    {act}
    children={frame}
  />
{:else}
  {@render frame(placeholder)}
{/if}
