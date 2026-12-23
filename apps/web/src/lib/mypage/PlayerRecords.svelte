<script lang="ts">
  import type { TacticId } from "@tetraboard/four-shogi/tactics-table";
  import type { BadgeShow } from "#lib/badges/catalog.ts";
  import FavoriteGames from "#lib/players/FavoriteGames.svelte";
  import Button from "@tetraboard/ui/Button";
  import RecentMatchCard from "./RecentMatchCard.svelte";
  import StatsCard from "./StatsCard.svelte";
  import type { MypageData } from "./records";
  import Segmented from "@tetraboard/ui/Segmented";
  import Sheet from "@tetraboard/ui/Sheet";
  import { lobbyGame, lobbyGames } from "#lib/lobby/catalog.ts";
  import { matchPages } from "#lib/records/match-pages.svelte.ts";
  import { emptyMatches, matchKindLabels, type MatchKind } from "#lib/records/match-kind.ts";

  let {
    showStandings = true,
    badges = "earned",
    matchesUrl,
    mypage,
    favoriteGames = [],
    statsEntry,
    usedTactics,
    now,
  }: {
    showStandings?: boolean;
    badges?: BadgeShow;
    matchesUrl: string;
    mypage: MypageData;
    favoriteGames?: readonly string[];
    usedTactics?: readonly TacticId[] | undefined;
    statsEntry?: boolean | undefined;
    now: number;
  } = $props();

  const kindOptions = [
    { value: "all", label: "すべて" },
    ...(["rated", "human", "cpu", "tournament"] as const).map((value) => ({
      value,
      label: matchKindLabels[value],
    })),
  ] as const;
  const gameOptions = [{ id: "", name: "すべてのゲーム" }, ...lobbyGames];
  let gameSheet = $state(false);
  const history = matchPages(
    () => mypage.recent,
    () => mypage.recentFilter ?? {},
    () => matchesUrl,
  );
  const selectedGame = $derived(lobbyGame(history.filter.game ?? ""));
  const filtered = $derived(Boolean(history.filter.kind || history.filter.game));
  function changeKind(value: MatchKind | "all" | undefined) {
    const { game } = history.filter;
    history.select({ ...(game && { game }), ...(value && value !== "all" && { kind: value }) });
  }
  function changeGame(game: string) {
    gameSheet = false;
    const { kind } = history.filter;
    history.select({ ...(kind && { kind }), ...(game && { game }) });
  }
</script>

{#snippet empty()}
  <div class="empty">
    <p>まだ対局がありません。</p>
    <Button href="/" variant="primary">ロビーへ</Button>
  </div>
{/snippet}

<div class="columns">
  <section aria-labelledby="standings">
    <FavoriteGames {favoriteGames} />
    <h2 id="standings">戦績</h2>
    {#if !showStandings}
      {@render empty()}
    {:else}
      <StatsCard
        {statsEntry}
        {usedTactics}
        {badges}
        standings={mypage.standings}
        ratings={mypage.ratings}
        trends={mypage.trends}
        tournamentWins={mypage.tournamentWins}
        knockouts={mypage.knockouts}
        tournaments={mypage.tournaments}
      />
    {/if}
  </section>
  <section aria-labelledby="recent-matches">
    <h2 id="recent-matches">最近の対局</h2>
    {#if mypage.total || history.matches.length || filtered || history.busy || history.failed}
      <div class="filters">
        <div class="kinds" role="group" aria-label="対局の種類">
          <Segmented
            name="match-kind"
            options={kindOptions}
            bind:value={() => history.filter.kind ?? "all", changeKind}
          />
        </div>
        <Button size="small" aria-haspopup="dialog" onclick={() => (gameSheet = true)}>
          ゲーム: {selectedGame?.name ?? "すべて"} <span aria-hidden="true">▾</span>
        </Button>
      </div>
    {/if}
    <div aria-busy={history.busy} class:loading={history.busy}>
      {#if history.matches.length}
        <ul role="list">
          {#each history.matches as match (match.publicId)}
            <li><RecentMatchCard {match} {now} /></li>
          {/each}
        </ul>
      {:else if !history.busy && !history.failed}
        {#if filtered}
          <div class="empty">
            <p>{emptyMatches(history.filter)}</p>
            <Button onclick={() => history.select({})}>絞り込みを外す</Button>
          </div>
        {:else}
          {@render empty()}
        {/if}
      {/if}
    </div>
    {#if history.failed}
      <p class="error" role="alert">対局を読み込めませんでした。</p>
      <Button onclick={history.retry}>もう一度読む</Button>
    {:else if history.before}
      <div class="more">
        <Button disabled={history.busy} onclick={history.more}>もっと見る</Button>
      </div>
    {/if}
  </section>
</div>

{#if gameSheet}
  <Sheet label="ゲームで絞り込む" close={() => (gameSheet = false)}>
    <h2>ゲームで絞り込む</h2>
    <ul role="list" class="game-list">
      {#each gameOptions as game (game.id)}
        <li>
          <Button
            aria-pressed={game.id === (history.filter.game ?? "")}
            onclick={() => changeGame(game.id)}
          >
            {game.name}
            {#if game.id === (history.filter.game ?? "")}<span aria-hidden="true">✓</span>{/if}
          </Button>
        </li>
      {/each}
    </ul>
  </Sheet>
{/if}

<style>
  .filters {
    display: grid;
    justify-items: start;
    gap: var(--s2);
    margin-bottom: var(--s3);
  }
  .kinds {
    width: 100%;
  }
  .kinds :global(label span) {
    font-size: var(--fs-small);
    padding-inline: var(--s1);
    white-space: nowrap;
  }
  .game-list :global(button) {
    width: 100%;
    text-align: start;
  }
  .game-list :global(button[aria-pressed="true"]) {
    background: var(--c-accent-soft);
  }
  .loading {
    opacity: var(--disabled-opacity);
  }

  .columns {
    display: grid;
    grid-template-columns: var(--mypage-columns);
    gap: var(--mypage-column-gap);
    align-items: start;
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding: var(--s5) var(--s4) var(--s8);
  }
  section {
    min-width: 0;
  }
  h2 {
    margin: 0 0 var(--s3);
    font-size: var(--fs-lobby-title);
  }
  ul {
    display: grid;
    gap: var(--s2);
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .empty {
    padding: var(--s4);
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
    font-size: var(--fs-note);
  }
  .empty p {
    margin: 0 0 var(--s2);
    color: var(--c-muted);
  }
  .more {
    display: flex;
    justify-content: center;
    margin-top: var(--s3);
  }
  .error {
    color: var(--c-danger);
    font-size: var(--fs-note);
  }
</style>
