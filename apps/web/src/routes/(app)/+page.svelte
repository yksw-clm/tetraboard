<script lang="ts">
  import { page } from "$app/state";
  import { websiteJsonLd } from "#lib/seo/structured-data.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { homeMeta } from "#lib/shell/page-meta.ts";
  import { onMount } from "svelte";
  import FitText from "@tetraboard/ui/FitText";
  import { gameEntry } from "#lib/games/index.ts";
  import { lobbyGame, lobbyGames } from "#lib/lobby/catalog.ts";
  import ContinueCard from "#lib/lobby/ContinueCard.svelte";
  import GameCard from "#lib/lobby/GameCard.svelte";
  import type { PreviousMatch } from "#lib/lobby/previous-match.ts";
  import RoomList from "#lib/lobby/RoomList.svelte";
  import { createRoom } from "#lib/lobby/create-room.ts";
  import { refreshOpenRooms } from "#lib/lobby/refresh-open-rooms.ts";
  import AccountAvatar from "#lib/shell/AccountAvatar.svelte";
  import ChoiceChip from "@tetraboard/ui/ChoiceChip";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import type { PageProps } from "./$types";

  let { data }: Pick<PageProps, "data"> = $props();
  onMount(refreshOpenRooms);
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

  async function repeat(previous: PreviousMatch, withCpus: boolean) {
    const game = lobbyGame(previous.gameId);
    if (busy || !game) return;
    busy = true;
    previousError = "";
    try {
      const cpuCount = withCpus ? previous.cpus.length : 0;
      await createRoom(
        data.account,
        {
          gameId: previous.gameId,
          settings: previous.settings,
          ...(withCpus ? { seat: previous.seat, cpus: previous.cpus } : {}),
        },
        cpuCount < game.seats - 1,
      );
    } catch {
      previousError = "ルームを作れませんでした。";
    } finally {
      busy = false;
    }
  }
</script>

<PageMeta {...homeMeta} jsonLd={websiteJsonLd(page.url.origin)} />

<main>
  <GreenBand>
    {#if data.account.state === "none"}
      <h1>TetraBoard へようこそ</h1>
      <p>登録しなくても、すぐに遊べます。人数がそろわなくても CPU が入ります。</p>
    {:else}
      <h1 class="greeting">
        <AccountAvatar account={data.account} />
        <FitText text={`おかえりなさい、${data.account.profile.name}さん`} />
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
  </GreenBand>

  {#if data.rooms.length}
    <section class="rooms" aria-labelledby="lobby-rooms">
      <div class="room-heading">
        <h2 id="lobby-rooms">公開ルーム</h2>
        <span>{data.rooms.length}件</span>
      </div>
      <RoomList rooms={data.rooms} account={data.account} showGame />
    </section>
  {/if}
  <section class="games" aria-labelledby="lobby-games">
    <h2 id="lobby-games">ゲーム</h2>
    <div class="filters" role="group" aria-label="人数で絞り込む">
      {#each filters as { seats, label } (seats)}
        <ChoiceChip check pressed={filter === seats} onclick={() => (filter = seats)}>
          {label}
        </ChoiceChip>
      {/each}
    </div>
    <ul class="grid" role="list">
      {#each games as game (game.id)}
        <li>
          <GameCard {game} href={gameEntry(game.id) ? `/games/${game.id}` : undefined} />
        </li>
      {/each}
    </ul>
  </section>
</main>

<style>
  .games,
  .rooms {
    max-width: var(--app-lobby-width);
    margin-inline: auto;
  }
  h1,
  h2 {
    margin: 0 0 var(--s2);
    font-size: var(--fs-lobby-title);
  }
  .greeting {
    display: flex;
    align-items: center;
    gap: var(--s2);
    --avatar-size: var(--app-avatar-size);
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
  .rooms {
    padding: var(--s5) var(--s4) 0;
  }
  .room-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
  }
  .room-heading span {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .filters {
    display: flex;
    gap: var(--s2);
    margin-bottom: var(--s4);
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
