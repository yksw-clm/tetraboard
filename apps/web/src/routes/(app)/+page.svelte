<script lang="ts">
  import { playingElsewhereMessage } from "#lib/room/playing-elsewhere.ts";
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import { useSuspensionNotice } from "#lib/suspension/context.ts";
  import { page } from "$app/state";
  import { websiteJsonLd } from "#lib/seo/structured-data.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { homeMeta } from "#lib/shell/page-meta.ts";
  import { onMount, tick } from "svelte";
  import { flip as svelteFlip } from "svelte/animate";
  import FitText from "@tetraboard/ui/FitText";
  import { readDuration, readEase } from "@tetraboard/ui/motion";
  import { hasGame } from "#lib/games/ids.ts";
  import { lobbyGame, lobbyGames } from "#lib/lobby/catalog.ts";
  import ContinueCard from "#lib/lobby/ContinueCard.svelte";
  import GameCard from "#lib/lobby/GameCard.svelte";
  import { createFavorites } from "#lib/lobby/favorites.svelte.ts";
  import type { PreviousMatch } from "#lib/lobby/previous-match.ts";
  import LobbyBoard from "#lib/board/LobbyBoard.svelte";
  import LobbyAnnouncement from "#lib/announcements/LobbyAnnouncement.svelte";
  import LobbyTournament from "#lib/tournaments/LobbyTournament.svelte";
  import RoomList from "#lib/lobby/RoomList.svelte";
  import { createRoom } from "#lib/lobby/create-room.ts";
  import { refreshOpenRooms } from "#lib/lobby/refresh-open-rooms.ts";
  import { withoutLeftRooms } from "#lib/lobby/open-rooms.ts";
  import AccountAvatar from "#lib/shell/AccountAvatar.svelte";
  import Button from "@tetraboard/ui/Button";
  import ChoiceChip from "@tetraboard/ui/ChoiceChip";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import type { PageProps } from "./$types";

  const suspensionNotice = useSuspensionNotice();
  let { data }: Pick<PageProps, "data"> = $props();
  onMount(refreshOpenRooms);
  let filter = $state<"all" | "favorites" | 2 | 4>("all");
  const favorites = createFavorites(
    () => data.favorites,
    () => (data.account.state === "none" ? null : data.account.id),
  );
  let filterGroup: HTMLDivElement;
  let busy = $state(false);
  let previousError = $state("");
  let playingRoomId = $state<string>();
  const filters = [
    { value: "all", label: "すべて" },
    { value: "favorites", label: "お気に入り" },
    { value: 2, label: "2人" },
    { value: 4, label: "4人" },
  ] as const;
  const sorted = $derived([
    ...lobbyGames.filter(({ id }) => favorites.selected.has(id)),
    ...lobbyGames.filter(({ id }) => !favorites.selected.has(id)),
  ]);
  const games = $derived(
    sorted.filter(({ id, seats }) =>
      filter === "favorites" ? favorites.selected.has(id) : filter === "all" || filter === seats,
    ),
  );
  const previousGame = $derived(data.previous && lobbyGame(data.previous.gameId));
  const rooms = $derived(withoutLeftRooms(data.rooms));

  // 並べ替えで指の下に来た別の★を続けて押してしまうのを防ぐ。
  const POINTER_GUARD_MS = 400;
  let pointerGuardUntil = 0;
  let lastFilter: typeof filter = "all";
  let lastGames: typeof games | undefined;

  function focusFilter(value: "all" | "favorites") {
    filterGroup.querySelector<HTMLButtonElement>(`[data-filter="${value}"] button`)?.focus();
  }

  $effect.pre(() => {
    const visible = games;
    const currentFilter = filter;
    const moved =
      lastGames &&
      (lastGames.length !== visible.length || lastGames.some((game, i) => game !== visible[i]));
    const reordered = lastFilter === currentFilter && moved;
    lastGames = visible;
    lastFilter = currentFilter;
    if (!reordered) return;
    pointerGuardUntil = performance.now() + POINTER_GUARD_MS;
    const button = document.activeElement;
    if (!(button instanceof HTMLButtonElement) || !button.dataset.favoriteGame) return;
    void tick().then(() => {
      if (document.activeElement !== document.body) return;
      if (button.isConnected) button.focus({ preventScroll: true });
      else if (filter === "favorites") focusFilter("favorites");
    });
  });

  function toggleFavorite(id: string, event: MouseEvent) {
    if (event.detail !== 0 && performance.now() < pointerGuardUntil) return;
    favorites.toggle(id);
    if (filter === "favorites" && !favorites.selected.has(id)) {
      focusFilter("favorites");
    }
  }

  function flip(node: HTMLElement, positions: Parameters<typeof svelteFlip>[1]) {
    const style = getComputedStyle(node);
    try {
      return svelteFlip(node, positions, {
        duration: readDuration(style.getPropertyValue("--dur-base")),
        easing: readEase(style.getPropertyValue("--ease-move")),
      });
    } catch (error) {
      console.error(error);
      return { duration: 0 };
    }
  }

  async function repeat(previous: PreviousMatch, withCpus: boolean) {
    if (previous.kind === "rated") return;
    const game = lobbyGame(previous.gameId);
    if (busy || !game) return;
    busy = true;
    previousError = "";
    playingRoomId = undefined;
    try {
      if (await suspensionNotice?.block("いまはルームを作れません")) return;
      const cpuCount = withCpus ? previous.cpus.length : 0;
      const result = await createRoom(
        data.account,
        {
          gameId: previous.gameId,
          settings: previous.settings,
          ...(withCpus ? { seat: previous.seat, cpus: previous.cpus } : {}),
        },
        cpuCount < game.seats - 1,
      );
      if (result === "account_suspended") suspensionNotice?.rejected("いまはルームを作れません");
      else if (result) {
        previousError = playingElsewhereMessage;
        playingRoomId = result.roomId;
      }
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
        <PremiumNameSuffix premium={data.account.premium} />
      </h1>
      {#if data.previous && previousGame}
        {@const previous = data.previous}
        <ContinueCard
          game={previousGame}
          {previous}
          disabled={busy}
          error={previousError}
          {playingRoomId}
          create={(withCpus) => repeat(previous, withCpus)}
        />
      {/if}
    {/if}
  </GreenBand>

  {#if data.tournaments}<LobbyTournament events={data.tournaments} now={data.now} />{/if}
  {#if data.announcement}<LobbyAnnouncement announcement={data.announcement} />{/if}

  {#if rooms.length}
    <section class="rooms" aria-labelledby="lobby-rooms">
      <div class="room-heading">
        <h2 id="lobby-rooms">公開ルーム</h2>
        <span>{rooms.length}件</span>
      </div>
      <RoomList {rooms} account={data.account} showGame />
    </section>
  {/if}
  <section class="games" aria-labelledby="lobby-games">
    <div class="section-heading">
      <h2 id="lobby-games">ゲーム</h2>
      {#if favorites.selected.size === 0}<span>★を付けると先頭に</span>{/if}
    </div>
    <div class="filters" role="group" aria-label="絞り込む" bind:this={filterGroup}>
      {#each filters as { value, label } (value)}
        <span data-filter={value}>
          <ChoiceChip check pressed={filter === value} onclick={() => (filter = value)}>
            {label}
          </ChoiceChip>
        </span>
      {/each}
    </div>
    <div role="status">
      {#if favorites.failed}
        <p class="favorite-error">お気に入りを保存できませんでした。</p>
      {/if}
    </div>
    {#if filter === "favorites" && games.length === 0}
      <div class="empty">
        <p>★を付けたゲームが、ここに並びます。</p>
        <p class="empty-note">カードの右上の☆を押すと付けられます。</p>
        <Button
          size="small"
          class="show-all"
          onclick={() => {
            filter = "all";
            focusFilter("all");
          }}
        >
          すべてのゲームを見る
        </Button>
      </div>
    {:else}
      <ul class="grid" role="list">
        {#each games as game (game.id)}
          <li animate:flip>
            <GameCard
              {game}
              href={hasGame(game.id) ? `/games/${game.id}` : undefined}
              favorite={favorites.selected.has(game.id)}
              onfavorite={(event) => toggleFavorite(game.id, event)}
              rating={data.ratings.find(({ gameId }) => gameId === game.id)}
              ratedList={data.ratings.length > 0}
            />
          </li>
        {/each}
      </ul>
    {/if}
  </section>
  {#if data.boardTopics}<LobbyBoard topics={data.boardTopics} now={data.now} />{/if}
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
    gap: var(--s1);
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
  .room-heading,
  .section-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
  }
  .room-heading span,
  .section-heading span {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
    margin-bottom: var(--s4);
  }
  .favorite-error {
    color: var(--c-danger);
    margin-bottom: var(--s3);
  }
  .empty {
    display: grid;
    justify-items: center;
    gap: var(--s2);
    padding: var(--s6) var(--s4);
    border: var(--bw-strong) dashed var(--c-border);
    border-radius: var(--r-panel);
    text-align: center;
  }
  .empty p:first-child {
    font-size: var(--fs-body);
    font-weight: var(--fw-strong);
  }
  .empty-note {
    color: var(--c-muted);
  }
  .empty :global(.show-all) {
    border-width: var(--bw-badge);
    border-radius: var(--r-pill);
    padding-inline: var(--s4);
    font-size: var(--fs-note);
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
