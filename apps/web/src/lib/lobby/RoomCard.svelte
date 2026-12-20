<script lang="ts">
  import Avatar from "@tetraboard/ui/Avatar";
  import FitText from "@tetraboard/ui/FitText";
  import type { Account } from "#lib/auth.ts";
  import { modeLabels } from "#lib/games/shared/mode.ts";
  import { timeOptionLabel } from "#lib/games/shared/time-control.ts";
  import GameArt from "./GameArt.svelte";
  import { lobbyGame } from "./catalog";
  import { joinRoom } from "./join-room";
  import type { OpenRoom } from "./open-rooms";

  let {
    room,
    account,
    showGame = false,
  }: { room: OpenRoom; account: Account; showGame?: boolean } = $props();
  let joining = $state(false);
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
    try {
      await joinRoom(account, room.roomId);
    } finally {
      joining = false;
    }
  }
</script>

<article
  class="card"
  class:mine={room.mine}
  class:with-art={showGame && game}
  class:can-join={canJoin}
>
  {#if showGame && game}<div class="art"><GameArt game={game.id} /></div>{/if}
  <div class="heading">
    <h3><FitText text={room.name} minimum={0} /></h3>
    <span class="status" class:open class:playing>{status}</span>
  </div>
  <p class="settings">{settings}</p>
  <div class="seats">
    {#each room.seats as { kind, host }, index (index)}
      <Avatar {kind} {host} />
    {/each}
    <span class="count">{room.seats.length - room.openSeats}/{room.seats.length}人</span>
  </div>
  {#if canJoin}
    <div class="actions">
      <a class="action" {href}>観戦する</a>
      <a class="action primary" {href} onclick={join} aria-disabled={joining}>参加する</a>
    </div>
  {:else}
    <a class="action" class:primary={room.mine} {href}>{room.mine ? "ルームへ戻る" : "観戦する"}</a>
  {/if}
</article>

<style>
  .card {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: "heading heading" "settings settings" "seats action";
    align-items: center;
    gap: var(--s1) var(--s3);
    padding: var(--s3);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  .mine {
    background: var(--c-own);
  }
  .with-art {
    grid-template-columns: var(--lobby-room-art) minmax(0, 1fr) auto;
    grid-template-areas: "art heading heading" "art settings settings" "art seats action";
  }
  .can-join {
    grid-template-areas: "heading heading" "settings settings" "seats seats" "action action";
  }
  .with-art.can-join {
    grid-template-areas: "art heading heading" "art settings settings" "art seats seats" "action action action";
  }
  .actions {
    grid-area: action;
    justify-self: end;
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
  .seats {
    grid-area: seats;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s1);
    padding-top: var(--s2);
    --avatar-size: var(--lobby-room-avatar);
  }
  .count {
    margin-left: var(--s1);
    white-space: nowrap;
    font-size: var(--fs-label);
    font-weight: var(--fw-ui);
    color: var(--c-muted);
  }
  .action {
    display: grid;
    place-items: center;
    min-width: var(--lobby-room-action);
    min-height: var(--control);
    padding-inline: var(--s3);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-pill);
    background: var(--c-surface);
    color: var(--c-text);
    text-decoration: none;
    font-weight: var(--fw-strong);
    font-size: var(--fs-note);
    white-space: nowrap;
  }
  .card > .action {
    grid-area: action;
  }
  .primary {
    border-color: var(--c-accent);
    background: var(--c-accent);
    color: var(--c-surface);
  }
</style>
