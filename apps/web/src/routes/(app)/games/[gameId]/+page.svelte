<script lang="ts">
  import { rulesPath } from "#lib/how-to-play/pages.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { lobbyMeta } from "#lib/shell/page-meta.ts";
  import ChoiceChip from "@tetraboard/ui/ChoiceChip";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import Button from "@tetraboard/ui/Button";
  import PracticeSheet from "#lib/practice/PracticeSheet.svelte";
  import { onMount } from "svelte";
  import { openedByKeyboard } from "@tetraboard/ui/keyboard";
  import { modeLabels } from "#lib/games/shared/mode.ts";
  import CreateRoom from "#lib/lobby/CreateRoom.svelte";
  import GameArt from "#lib/lobby/GameArt.svelte";
  import RoomList from "#lib/lobby/RoomList.svelte";
  import type { lobbySettings } from "#lib/lobby/catalog.ts";
  import { createRoom } from "#lib/lobby/create-room.ts";
  import { refreshOpenRooms } from "#lib/lobby/refresh-open-rooms.ts";
  import { defaultRoomName } from "#lib/lobby/room-name.ts";
  import type { PageProps } from "./$types";

  let { data }: Pick<PageProps, "data"> = $props();
  const game = $derived(data.game);
  onMount(refreshOpenRooms);
  const filters = [
    { id: "all", label: "すべて" },
    { id: "open", label: "募集中" },
    { id: "playing", label: "対局中" },
  ] as const;
  let filter = $state<(typeof filters)[number]["id"]>("all");
  let practice = $state<{ keyboard: boolean }>();
  let creation = $state<{ keyboard: boolean }>();
  let busy = $state(false);
  const rooms = $derived(
    data.rooms.filter(
      (room) =>
        filter === "all" ||
        (filter === "open" && room.status === "waiting" && room.openSeats > 0) ||
        (filter === "playing" && room.status === "playing"),
    ),
  );
  function open(event: MouseEvent) {
    creation = { keyboard: openedByKeyboard(event) };
  }

  async function create(settings: ReturnType<typeof lobbySettings>, name: string) {
    if (busy) return;
    busy = true;
    try {
      await createRoom(data.account, { gameId: game.id, settings, name });
    } finally {
      busy = false;
    }
  }
</script>

<PageMeta {...lobbyMeta(game)} />

<main>
  <GreenBand>
    <div class="hero-body">
      <div class="art"><GameArt game={game.id} /></div>
      <div>
        <span>{game.seats}人・{game.modes.map((mode) => modeLabels[mode]).join("／")}</span>
        <h1>{game.name}</h1>
        <a class="rules-link" href={rulesPath(game.id)}>
          ルールと遊び方 <span aria-hidden="true">›</span>
        </a>
      </div>
      <div class="actions">
        {#if game.canAddCpu}
          <Button
            size="large"
            variant="band-primary"
            aria-haspopup="dialog"
            onclick={(event: MouseEvent) => (practice = { keyboard: openedByKeyboard(event) })}
          >
            CPU と練習
          </Button>
        {/if}
        <Button variant="band" size="large" aria-haspopup="dialog" onclick={open}>
          ルームを作る
        </Button>
      </div>
    </div>
  </GreenBand>
  <section aria-labelledby="public-rooms">
    <div class="heading">
      <h2 id="public-rooms">公開ルーム</h2>
      <span>{rooms.length}件</span>
    </div>
    {#if data.rooms.length || filter !== "all"}
      <div class="filters" role="group" aria-label="状態で絞り込む">
        {#each filters as { id, label } (id)}
          <ChoiceChip check pressed={filter === id} onclick={() => (filter = id)}>
            {label}
          </ChoiceChip>
        {/each}
      </div>
    {/if}
    {#if rooms.length}
      <RoomList {rooms} account={data.account} />
    {:else}
      <div class="empty">
        <p>いま公開されているルームはありません。</p>
        <span>ルームを作ると、ここに出ます。</span>
      </div>
    {/if}
  </section>
</main>

{#if practice}
  <PracticeSheet {game} keyboard={practice.keyboard} close={() => (practice = undefined)} />
{/if}

{#if creation}
  <CreateRoom
    {game}
    initialName={data.account.state === "none"
      ? defaultRoomName("ゲスト", game.name)
      : defaultRoomName(data.account.profile.name, game.name)}
    keyboard={creation.keyboard}
    {busy}
    close={() => (creation = undefined)}
    {create}
  />
{/if}

<style>
  section {
    max-width: var(--app-lobby-width);
    margin-inline: auto;
  }
  .hero-body {
    display: grid;
    grid-template-columns: var(--lobby-resume-art) minmax(0, 1fr);
    align-items: center;
    gap: var(--s4);
  }
  .rules-link {
    display: inline-block;
    color: inherit;
    font-weight: var(--fw-ui);
    margin-block-start: var(--s1);
  }
  .hero-body div > span {
    color: var(--c-lobby-lime);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  .art {
    overflow: hidden;
    border-radius: var(--r-button);
    --lobby-art-ratio: 1;
    --lobby-art-inset: 0;
  }
  h1,
  h2 {
    margin: 0;
    font-size: var(--fs-lobby-title);
  }
  h1 {
    font-size: var(--fs-lobby-greeting);
  }
  .actions {
    grid-column: 1 / -1;
    display: grid;
    gap: var(--s2);
  }
  @media (min-width: 1024px) {
    .hero-body {
      grid-template-columns: var(--lobby-resume-art) minmax(0, 1fr) var(--lobby-resume-actions);
    }
    .actions {
      grid-column: auto;
    }
  }
  section {
    padding: var(--s5) var(--s4) var(--s6);
  }
  .heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: var(--s3);
  }
  .heading span,
  .empty span {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .filters {
    display: flex;
    gap: var(--s2);
    margin-bottom: var(--s4);
  }
  .empty {
    display: grid;
    gap: var(--s1);
    padding: var(--s6) var(--s4);
    border: var(--bw-badge) dashed var(--c-border);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    text-align: center;
  }
  .empty p {
    margin: 0;
    font-weight: var(--fw-strong);
  }
</style>
