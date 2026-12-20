<script lang="ts">
  import { openedByKeyboard } from "@tetraboard/ui/keyboard";
  import FitText from "@tetraboard/ui/FitText";
  import { goto } from "$app/navigation";
  import { gameEntry } from "#lib/games/index.ts";
  import { lobbyGame, lobbyGames, type LobbyGame } from "#lib/lobby/catalog.ts";
  import ContinueCard from "#lib/lobby/ContinueCard.svelte";
  import CreateRoom from "#lib/lobby/CreateRoom.svelte";
  import GameCard from "#lib/lobby/GameCard.svelte";
  import type { PreviousMatch } from "#lib/lobby/previous-match.ts";
  import { post } from "#lib/room/connection.ts";
  import type { CreateRoomResponse } from "#lib/room-api.ts";
  import type { PageProps } from "./$types";

  let { data }: Pick<PageProps, "data"> = $props();
  let selection = $state<{ game: LobbyGame; keyboard: boolean }>();
  let filter = $state<0 | 2 | 4>(0);
  let busy = $state(false);
  let previousError = $state("");
  const filters = [
    { seats: 0, label: "すべて" },
    { seats: 2, label: "2人" },
    { seats: 4, label: "4人" },
  ] as const;
  const games = $derived(lobbyGames.filter((game) => filter === 0 || filter === game.seats));
  const previousGame = $derived(data.previous && lobbyGame(data.previous.gameId));

  async function createRoom(body: {
    gameId: string;
    settings: unknown;
    seat?: number;
    cpus?: PreviousMatch["cpus"];
  }) {
    if (busy) return;
    busy = true;
    try {
      if (data.account.state === "none") {
        const guest = await post("/api/session/guest");
        if (!guest.ok) throw new Error("guest");
      }
      const response = await post("/api/rooms", body);
      if (!response.ok) throw new Error("create");
      const { roomId } = (await response.json()) as CreateRoomResponse;
      await goto(`/rooms/${roomId}`);
    } finally {
      busy = false;
    }
  }

  async function repeat(previous: PreviousMatch, withCpus: boolean) {
    previousError = "";
    try {
      await createRoom({
        gameId: previous.gameId,
        settings: previous.settings,
        ...(withCpus ? { seat: previous.seat, cpus: previous.cpus } : {}),
      });
    } catch {
      previousError = "ルームを作れませんでした。";
    }
  }
</script>

<svelte:head><title>TetraBoard</title></svelte:head>

<main>
  <div class="hero">
    <div class="hero-body">
      {#if data.account.state === "none"}
        <h1>TetraBoard へようこそ</h1>
        <p>登録しなくても、すぐに遊べます。人数がそろわなくても CPU が入ります。</p>
      {:else}
        <h1 class="greeting">
          <FitText
            text={`おかえりなさい、${data.account.state === "guest" ? "ゲスト" : "プレイヤー"}さん`}
          />
        </h1>
        {#if data.previous && previousGame}
          {@const previous = data.previous}
          <ContinueCard
            game={previousGame}
            {previous}
            disabled={busy}
            error={previousError}
            create={(withCpus) => repeat(previous, withCpus)}
          />
        {/if}
      {/if}
    </div>
  </div>

  <section class="games" aria-labelledby="lobby-games">
    <h2 id="lobby-games">ゲーム</h2>
    <div class="filters" role="group" aria-label="人数で絞り込む">
      {#each filters as { seats, label } (seats)}
        <button type="button" aria-pressed={filter === seats} onclick={() => (filter = seats)}>
          {#if filter === seats}<span aria-hidden="true">✓ </span>{/if}{label}
        </button>
      {/each}
    </div>
    <ul class="grid" role="list">
      {#each games as game (game.id)}
        <li>
          <GameCard
            {game}
            open={gameEntry(game.id)
              ? (event) => (selection = { game, keyboard: openedByKeyboard(event) })
              : undefined}
          />
        </li>
      {/each}
    </ul>
  </section>
</main>

{#if selection}
  {@const game = selection.game}
  <CreateRoom
    {game}
    keyboard={selection.keyboard}
    {busy}
    close={() => (selection = undefined)}
    create={(settings) => createRoom({ gameId: game.id, settings })}
  />
{/if}

<style>
  .hero {
    background:
      radial-gradient(
          circle,
          var(--c-lobby-dots) var(--lobby-dot-radius),
          transparent var(--lobby-dot-edge)
        )
        0 0 / var(--lobby-dot-spacing) var(--lobby-dot-spacing),
      linear-gradient(160deg, var(--c-lobby-green), var(--c-lobby-green-dark));
    color: var(--c-surface);
    padding: var(--s5) var(--s4) var(--s6);
  }
  .hero-body,
  .games {
    max-width: var(--app-lobby-width);
    margin-inline: auto;
  }
  h1,
  h2 {
    margin: 0 0 var(--s2);
    font-size: var(--fs-lobby-title);
  }
  .greeting {
    margin: 0;
    --fit-base: var(--fs-lobby-greeting);
  }
  .greeting:not(:last-child) {
    margin-bottom: var(--s4);
  }
  p {
    margin: 0;
    font-size: var(--fs-note);
  }
  .games {
    padding: var(--s5) var(--s4) var(--s8);
  }
  h2 {
    margin-bottom: var(--s3);
  }
  .filters {
    display: flex;
    gap: var(--s2);
    margin-bottom: var(--s4);
  }
  .filters button {
    min-height: var(--control-sm);
    padding: var(--s1) var(--s4);
    border: var(--bw-badge) solid var(--c-border);
    border-radius: var(--r-pill);
    background: var(--c-surface);
    font-weight: var(--fw-ui);
    font-size: var(--fs-note);
    cursor: pointer;
  }
  .filters button[aria-pressed="true"] {
    border-color: var(--c-accent);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  @media (min-width: 1024px) {
    .grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
</style>
