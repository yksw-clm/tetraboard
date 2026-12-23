<script lang="ts">
  import type { TacticId } from "@tetraboard/four-shogi/tactics-table";
  import TacticEntry from "#lib/tactics/TacticEntry.svelte";
  import BadgeShelf from "#lib/badges/BadgeShelf.svelte";
  import type { BadgeShow } from "#lib/badges/catalog.ts";
  import { modeLabels } from "#lib/games/shared/mode.ts";
  import { lobbyGames, type LobbyMode, type LobbyGame } from "#lib/lobby/catalog.ts";
  import { isPlacement, placementGames } from "@tetraboard/rating/public";
  import ChoiceChip from "@tetraboard/ui/ChoiceChip";
  import Crown from "@tetraboard/ui/Crown";
  import Trophy from "@tetraboard/ui/Trophy";
  import PremiumBadge from "#lib/premium/PremiumBadge.svelte";
  import ResultsBar from "./ResultsBar.svelte";
  import { headlineRate, rate, resultsFor, type MypageData } from "./records";

  let {
    standings,
    ratings,
    trends,
    tournamentWins,
    knockouts,
    tournaments,
    statsEntry,
    usedTactics,
    badges,
  }: Pick<
    MypageData,
    "standings" | "ratings" | "trends" | "tournamentWins" | "knockouts" | "tournaments"
  > & {
    badges: BadgeShow;
    usedTactics?: readonly TacticId[] | undefined;
    statsEntry?: boolean | undefined;
  } = $props();
  let selected = $state<LobbyGame>();
  let mode = $state<LobbyMode>("singles");
  const game = $derived(
    selected ??
      lobbyGames.find(({ id }) => standings.some((row) => row.gameId === id)) ??
      lobbyGames.find(({ id }) =>
        [...ratings, ...trends, ...tournamentWins, ...tournaments].some((row) => row.gameId === id),
      ) ??
      lobbyGames[0],
  );
  const showRating = $derived(game.seats === 2 || mode === "singles");
  const currentRating = $derived(
    showRating ? ratings.find(({ gameId }) => gameId === game.id) : undefined,
  );
  const trend = $derived(
    showRating ? trends.filter(({ gameId }) => gameId === game.id).map(({ rating }) => rating) : [],
  );
  const wins = $derived(tournamentWins.find(({ gameId }) => gameId === game.id)?.wins ?? 0);
  const knockoutStats = $derived(knockouts.find(({ gameId }) => gameId === game.id));
  const points = $derived.by(() => {
    if (trend.length < 2) return "";
    const low = Math.min(...trend);
    const span = Math.max(...trend) - low;
    return trend
      .map((value, i) => {
        const x = (100 * i) / (trend.length - 1);
        const y = span === 0 ? 18 : 34 - (32 * (value - low)) / span;
        return `${x},${y}`;
      })
      .join(" ");
  });
  const rows = $derived(standings.filter((row) => row.gameId === game.id && row.mode === mode));
  const total = $derived(rows.reduce((sum, row) => sum + row.count, 0));
  const headline = $derived(headlineRate(game.seats, mode, rows));
  const buckets = $derived(
    resultsFor(game.seats, mode).map((result) => ({
      result,
      count: rows.find((row) => row.result === result)?.count ?? 0,
    })),
  );
</script>

<div class="games" role="group" aria-label="ゲーム">
  {#each lobbyGames as option (option.id)}
    <ChoiceChip
      pressed={game.id === option.id}
      onclick={() => {
        selected = option;
        mode = "singles";
      }}
    >
      {option.name}
    </ChoiceChip>
  {/each}
</div>
<div class="card">
  <div class="heading">
    <div class="game-heading">
      <h3>{game.name}</h3>
      {#if currentRating}
        {@const placement = isPlacement(currentRating.games)}
        <span class="rating" class:placement>
          <Trophy muted={placement} />
          <span>
            <span class="rating-label">{placement ? "認定中 " : "レート "}</span>{placement
              ? `${currentRating.games}/${placementGames}局`
              : currentRating.rating}
          </span>
        </span>
      {/if}
      <a class="ranking-link" href={`/games/${game.id}/ranking`}>
        ランキング <span aria-hidden="true">›</span>
      </a>
    </div>
    {#if game.seats === 4}
      <div class="modes" role="group" aria-label="モード">
        {#each game.modes as option (option)}
          <ChoiceChip pressed={mode === option} onclick={() => (mode = option)}>
            {modeLabels[option]}
          </ChoiceChip>
        {/each}
      </div>
    {/if}
  </div>
  {#if trend.length >= 2}
    <svg
      class="trend"
      viewBox="0 0 100 36"
      preserveAspectRatio="none"
      role="img"
      aria-label={`最近${trend.length}局のレート。${trend[0]}から${trend.at(-1)}`}
    >
      <polyline
        {points}
        fill="none"
        stroke="var(--c-chart-1)"
        stroke-width="2"
        vector-effect="non-scaling-stroke"
      />
    </svg>
    <p class="trend-note" aria-hidden="true">最近{trend.length}局のレート</p>
  {/if}
  {#if wins > 0}
    <p class="wins">
      <span class="crown" aria-hidden="true"><Crown /></span>
      <span>大会優勝 <b>{wins}</b>回</span>
    </p>
  {/if}
  {#if total === 0}
    <p class="empty">まだ対局がありません。</p>
  {:else}
    <p class="count">
      <span><b>{total}</b>局</span>
      <span>{headline.label} {headline.value}</span>
    </p>
    <ResultsBar {buckets} />
    {#if mode === "singles" && knockoutStats}
      <p class="knockouts">
        撃破 <b>{knockoutStats.knockouts}</b>・撃破率 {rate(
          knockoutStats.knockouts,
          knockoutStats.games,
        )}・完全優勝 <b>{knockoutStats.perfect}</b>回
      </p>
    {/if}
  {/if}
  <p class="note">人どうしの対局、レート戦、大会の記録です。</p>
  {#key game.id}
    <BadgeShelf gameId={game.id} {standings} {knockouts} {tournaments} show={badges} />
  {/key}
  {#if usedTactics && game.id === "four-shogi" && mode === "singles"}
    <TacticEntry used={usedTactics} />
  {/if}
  {#if statsEntry}
    <a
      class="detail"
      href={`/account/stats?game=${game.id}${game.seats === 4 && mode === "doubles" ? "&mode=doubles" : ""}`}
    >
      <span class="detail-label">詳しい戦績 <PremiumBadge /></span>
      <span class="chevron" aria-hidden="true">›</span>
    </a>
  {/if}
</div>

<style>
  .detail,
  .detail-label {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  .detail {
    justify-content: space-between;
    margin: var(--s3) calc(-1 * var(--s4)) calc(-1 * var(--s4));
    padding: var(--s3) var(--s4);
    border-top: var(--bw) solid var(--c-border);
    border-radius: 0 0 var(--r-panel) var(--r-panel);
    color: var(--c-accent-text);
    font-size: var(--fs-note);
    font-weight: var(--fw-strong);
    text-decoration: none;
  }
  .detail:hover {
    background: var(--c-row);
  }
  .chevron {
    font-size: var(--fs-heading);
    line-height: 1;
  }
  .games,
  .modes {
    display: flex;
  }
  .modes {
    flex-wrap: wrap;
  }
  .games {
    gap: var(--s2);
    overflow-x: auto;
    margin-bottom: var(--s4);
    padding: var(--bw-strong);
    margin-inline: calc(-1 * var(--bw-strong));
    scrollbar-width: none;
    --choice-padding: var(--s3);
  }
  .modes {
    gap: var(--s1);
    --choice-height: var(--mypage-mode-height);
    --choice-padding: var(--s2);
    --choice-font: var(--fs-label);
  }
  .card {
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
    padding: var(--s4);
  }
  .ranking-link {
    margin-inline-start: auto;
    color: var(--c-accent);
    font-size: var(--fs-small);
    white-space: nowrap;
  }
  .heading,
  .game-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s2);
  }
  .heading {
    justify-content: space-between;
  }
  h3 {
    margin: 0;
    font-size: var(--fs-lobby-game);
  }
  .rating,
  .wins,
  .crown {
    display: flex;
    align-items: center;
  }
  .rating {
    gap: var(--s1);
    font-size: var(--fs-count);
    font-weight: var(--fw-strong);
    font-variant-numeric: tabular-nums;
  }
  .rating.placement {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .rating-label {
    position: absolute;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
    overflow: hidden;
    white-space: nowrap;
  }
  .trend {
    display: block;
    width: 100%;
    height: calc(var(--s8) + var(--s4));
    margin-top: var(--s3);
  }
  .trend-note {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .wins {
    gap: var(--s1);
    margin: var(--s3) 0 0;
    font-size: var(--fs-note);
  }
  .count,
  .knockouts,
  .empty,
  .note {
    margin: var(--s3) 0 0;
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .count {
    display: flex;
    align-items: baseline;
    gap: var(--s4);
    margin-bottom: var(--s2);
  }
  .count b {
    color: var(--c-text);
    font-size: var(--fs-mypage-total);
  }
  .knockouts b {
    color: var(--c-text);
    font-weight: var(--fw-strong);
  }
  .note {
    font-size: var(--fs-small);
  }
</style>
