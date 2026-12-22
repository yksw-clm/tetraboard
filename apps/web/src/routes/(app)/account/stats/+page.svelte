<script lang="ts">
  import { goto } from "$app/navigation";
  import ChoiceChip from "@tetraboard/ui/ChoiceChip";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import Segmented from "@tetraboard/ui/Segmented";
  import { modeLabels } from "#lib/games/shared/mode.ts";
  import { lobbyGame, type LobbyMode } from "#lib/lobby/catalog.ts";
  import type { StatsPeriod } from "#lib/mypage/detailed-stats.ts";
  import DetailedStatsView from "#lib/mypage/stats/DetailedStatsView.svelte";
  import StatsPreview from "#lib/mypage/stats/StatsPreview.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import type { PageProps } from "./$types";

  let { data }: Pick<PageProps, "data"> = $props();
  const game = $derived(data.access === "stats" ? lobbyGame(data.stats.gameId) : undefined);
  const periods = [
    { value: "all", label: "全期間" },
    { value: "year", label: "1年" },
    { value: "3m", label: "3か月" },
  ] as const;
  function href(gameId: string, mode: LobbyMode, period: StatsPeriod) {
    const query = new URLSearchParams({ game: gameId });
    if (mode === "doubles") query.set("mode", mode);
    if (period !== "all") query.set("period", period);
    return `/account/stats?${query}`;
  }
  function changePeriod(period: StatsPeriod | undefined) {
    if (data.access !== "stats" || !period || period === data.stats.period) return;
    void goto(href(data.stats.gameId, data.stats.mode, period), {
      replace: true,
      reset: false,
    });
  }
  function centerGame(nav: HTMLElement) {
    const selected = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (!selected || nav.scrollWidth <= nav.clientWidth) return;
    const y = window.scrollY;
    selected.scrollIntoView({ inline: "center", block: "nearest" });
    if (window.scrollY !== y) window.scrollTo({ top: y, behavior: "instant" });
  }
</script>

<PageMeta title="詳しい戦績 | TetraBoard" noindex />

<main>
  <GreenBand compact>
    <a class="back" href="/account"><span aria-hidden="true">‹ </span>マイページ</a>
    <h1>詳しい戦績</h1>
  </GreenBand>
  <div class="body">
    {#if data.access === "stats"}
      {@const stats = data.stats}
      {#key stats.gameId}
        <nav aria-label="ゲーム" {@attach centerGame}>
          {#each data.games as option (option.id)}
            <ChoiceChip
              href={href(
                option.id,
                option.id === stats.gameId ? stats.mode : "singles",
                stats.period,
              )}
              pressed={option.id === stats.gameId}
            >
              {option.name}
            </ChoiceChip>
          {/each}
        </nav>
      {/key}
      <div class="filters">
        {#if game?.seats === 4}
          <div class="modes" role="group" aria-label="モード">
            {#each game.modes as mode (mode)}
              <ChoiceChip href={href(game.id, mode, stats.period)} pressed={stats.mode === mode}>
                {modeLabels[mode]}
              </ChoiceChip>
            {/each}
          </div>
        {/if}
        <div class="period" role="group" aria-label="期間">
          <Segmented
            name="stats-period"
            options={periods}
            bind:value={() => stats.period, changePeriod}
          />
        </div>
      </div>
      <DetailedStatsView {stats} now={data.now} />
    {:else}
      <StatsPreview />
    {/if}
  </div>
</main>

<style>
  .back {
    color: var(--c-lobby-lime);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
    text-decoration: none;
  }
  .back:hover {
    text-decoration: underline;
  }
  h1 {
    margin: 0;
    font-size: var(--fs-lobby-title);
  }
  .body {
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding: var(--s4) var(--s4) var(--s8);
  }
  nav {
    display: flex;
    gap: var(--s2);
    overflow-x: auto;
    margin-bottom: var(--s3);
    padding: var(--bw-strong);
    margin-inline: calc(-1 * var(--bw-strong));
    scrollbar-width: none;
    --choice-padding: var(--s3);
  }
  .filters {
    display: grid;
    gap: var(--s2);
    margin-bottom: var(--s3);
  }
  .modes {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1);
    --choice-height: var(--mypage-mode-height);
    --choice-padding: var(--s2);
    --choice-font: var(--fs-label);
  }
  .period {
    width: 100%;
  }
  @media (min-width: 600px) {
    .filters {
      display: flex;
      align-items: center;
    }
    .period {
      margin-inline-start: auto;
      max-width: var(--stats-period-width);
    }
  }
</style>
