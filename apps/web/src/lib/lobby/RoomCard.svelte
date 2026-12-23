<script lang="ts">
  import { playingElsewhereMessage, playingRoomHref } from "#lib/room/playing-elsewhere.ts";
  import { useSuspensionNotice } from "#lib/suspension/context.ts";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import Avatar from "@tetraboard/ui/Avatar";
  import Button from "@tetraboard/ui/Button";
  import FitText from "@tetraboard/ui/FitText";
  import RatedMark from "@tetraboard/ui/RatedMark";
  import type { Account } from "#lib/auth.ts";
  import { modeLabels } from "#lib/games/shared/mode.ts";
  import { timeOptionLabel } from "#lib/games/shared/time-control.ts";
  import GameArt from "./GameArt.svelte";
  import { lobbyGame } from "./catalog";
  import { joinRoom } from "./join-room";
  import type { OpenRoom } from "./open-rooms";

  const suspensionNotice = useSuspensionNotice();
  let {
    room,
    account,
    showGame = false,
  }: { room: OpenRoom; account: Account; showGame?: boolean } = $props();
  let joining = $state(false);
  let playingRoomId = $state<string>();
  const game = $derived(lobbyGame(room.gameId));
  const playing = $derived(room.status === "playing");
  const open = $derived(room.status === "waiting" && room.openSeats > 0);
  const canJoin = $derived(open && !room.mine);
  const status = $derived(playing ? "対局中" : open ? "募集中" : "満席");
  const href = $derived(`/rooms/${room.roomId}`);
  const time = $derived(room.timeControl);
  const settings = $derived(
    [
      showGame ? game?.name : undefined,
      room.mode ? modeLabels[room.mode] : undefined,
      time
        ? `${timeOptionLabel("main", time.mainMs)}＋${timeOptionLabel("byoyomi", time.byoyomiMs)}`
        : undefined,
      room.gameId === "four-shogi" &&
      room.mode === "singles" &&
      room.threePlayerAttackProhibited === false
        ? "三人攻撃あり"
        : undefined,
    ]
      .filter(Boolean)
      .join("・"),
  );

  async function join(event: MouseEvent) {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    event.preventDefault();
    if (joining) return;
    joining = true;
    playingRoomId = undefined;
    try {
      if (await suspensionNotice?.block()) return;
      const result = await joinRoom(account, room.roomId);
      if (result === "account_suspended") suspensionNotice?.rejected();
      else playingRoomId = result?.roomId;
    } finally {
      joining = false;
    }
  }
</script>

<article class="card" class:mine={room.mine} class:with-art={showGame && game}>
  {#if showGame && game}<div class="art"><GameArt game={game.id} /></div>{/if}
  <div class="heading">
    <h3><FitText text={room.name} minimum={0} /></h3>
    {#if room.rated}<RatedMark />{/if}
    <span class="status" class:open class:playing>{status}</span>
  </div>
  <p class="settings">{settings}</p>
  <div class="room-footer">
    <div class="seats">
      {#each room.seats as { kind, host, avatar, premium }, index (index)}
        <Avatar ringSpace {kind} {host} {premium} {...avatarImage(avatar)} />
      {/each}
      <span class="count">{room.seats.length - room.openSeats}/{room.seats.length}人</span>
    </div>
    <div class="actions">
      {#if canJoin}
        <Button size="compact" {href}>観戦する</Button>
        <Button size="compact" variant="primary" {href} onclick={join} aria-disabled={joining}>
          参加する
        </Button>
      {:else}
        <Button size="compact" variant={room.mine ? "primary" : "default"} {href}>
          {room.mine ? "ルームへ戻る" : "観戦する"}
        </Button>
      {/if}
    </div>
  </div>
  {#if playingRoomId}
    <div class="playing-elsewhere">
      <span role="alert">{playingElsewhereMessage}</span>
      <Button size="compact" href={playingRoomHref(playingRoomId)}>対局へ戻る</Button>
    </div>
  {/if}
</article>

<style>
  .card {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "heading" "settings" "footer";
    align-content: start;
    height: 100%;
    gap: var(--s1) var(--s3);
    padding: var(--s3);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  .playing-elsewhere {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s2);
    font-size: var(--fs-label);
  }
  .mine {
    background: var(--c-own);
  }
  .with-art {
    grid-template-columns: var(--lobby-room-art) minmax(0, 1fr);
    grid-template-areas: "art heading" "art settings" "art footer";
  }
  .actions {
    flex: none;
    margin-inline-start: auto;
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    gap: var(--s2);
  }
  .art {
    grid-area: art;
    align-self: start;
    overflow: hidden;
    border-radius: var(--r-chip);
    --lobby-art-ratio: 1;
    --lobby-art-inset: 0;
  }
  .heading {
    grid-area: heading;
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-width: 0;
  }
  h3 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: var(--fs-body);
    --fit-base: var(--fs-body);
  }
  .status {
    flex: none;
    padding: var(--bw) var(--s2);
    border-radius: var(--r-pill);
    background: var(--c-chip);
    color: var(--c-chip-text);
    font-size: var(--fs-small);
    font-weight: var(--fw-strong);
  }
  .status.open {
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
  }
  .status.playing {
    background: var(--c-note-bg);
    color: var(--c-note-text);
  }
  .settings {
    grid-area: settings;
    margin: 0;
    font-size: var(--fs-label);
    color: var(--c-muted);
  }
  .room-footer {
    grid-area: footer;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s1);
    padding-top: var(--s2);
  }
  .seats {
    display: flex;
    flex: none;
    align-items: center;
    gap: calc(var(--s1) / 2);
    --avatar-size: var(--lobby-room-avatar);
    --avatar-ring-w: 1.5px;
  }
  .count {
    white-space: nowrap;
    font-size: var(--fs-label);
    font-weight: var(--fw-ui);
    color: var(--c-muted);
  }
</style>
