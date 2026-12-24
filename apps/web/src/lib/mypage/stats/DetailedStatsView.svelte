<script lang="ts">
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import { placementGames } from "@tetraboard/rating/public";
  import Avatar from "@tetraboard/ui/Avatar";
  import Button from "@tetraboard/ui/Button";
  import DirectionBadge from "@tetraboard/ui/DirectionBadge";
  import StoneBadge from "@tetraboard/stone-ui/StoneBadge";
  import FitText from "@tetraboard/ui/FitText";
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import type { DetailedStats, Ending, EndingKind } from "../detailed-stats.ts";
  import { headlineRate, joinedMonth, resultLabel, type MatchResult } from "../records.ts";
  import ResultsBar from "../ResultsBar.svelte";
  import RatingChart from "./RatingChart.svelte";
  import { seatMarks } from "./seat-marks.ts";
  import StatsPanel from "./StatsPanel.svelte";

  let { stats, now }: { stats: DetailedStats; now: number } = $props();
  const game = $derived(lobbyGame(stats.gameId));
  const four = $derived((game?.seats ?? stats.turns.length) === 4);
  const marks = $derived(seatMarks(stats.gameId));
  const ranked = $derived(four && stats.mode === "singles");
  const rate = $derived(headlineRate(game?.seats ?? 2, stats.mode, stats.results));
  const peak = $derived(stats.rating?.peak);
  const placement = $derived(stats.rating?.placement);
  type Tile = { label: string; value: string | number; unit?: string; sub?: string };
  const tiles = $derived.by(() => {
    const rows: Tile[] = [
      { label: "対局", value: stats.total, unit: "局" },
      {
        label: rate.label,
        value: stats.total < 5 ? "–" : rate.value,
        ...(stats.total < 5 ? { sub: "5局から" } : {}),
      },
    ];
    if (ranked)
      rows.push({ label: "平均順位", value: stats.averageRank?.toFixed(2) ?? "–", unit: "位" });
    if (stats.rating) {
      if (placement != null)
        rows.push({
          label: "最高レート",
          value: "認定中",
          sub: `${placement}/${placementGames}局`,
        });
      else if (peak)
        rows.push({
          label: "最高レート",
          value: peak.rating,
          sub: joinedMonth(peak.at).replace(/から$/, ""),
        });
      else rows.push({ label: "最高レート", value: "–" });
    }
    rows.push({ label: "最長連勝", value: stats.bestStreak, unit: ranked ? "連続1位" : "連勝" });
    return rows.slice(0, 4);
  });
  const reasons: Record<EndingKind, string> = {
    checkmate: "詰み",
    stones: "石の数",
    five: "五目",
    resigned: "投了",
    timeout: "時間切れ",
    left: "切断・退室",
    unknown: "途中で抜けた",
    other: "そのほか",
  };
  const rankColors = ["--c-crown", "--c-mypage-rank-2", "--c-mypage-rank-3", "--c-empty"];
  const sum = (rows: readonly { count: number }[]) =>
    rows.reduce((total, { count }) => total + count, 0);
  const unknownTurns = $derived(
    stats.total - stats.turns.reduce((total, turn) => total + sum(turn.results), 0),
  );
  const countOf = (rows: DetailedStats["results"], key: MatchResult) =>
    rows.find(({ result }) => result === key)?.count ?? 0;
  const record = (win: number, loss: number, draw: number) =>
    `${win}勝 ${loss}敗${draw ? ` ${draw}分` : ""}`;
  const names = $derived(
    stats.gameId === "shogi" ? ["先手", "後手"] : ["黒（先手）", "白（後手）"],
  );
  const chart = $derived(
    stats.rating && (stats.total > 0 || stats.rating.points.length > 0) ? stats.rating : null,
  );
  const seatsOnRight = $derived(
    four && stats.mode === "singles" && (chart?.points.length ?? 0) >= 2,
  );
</script>

{#snippet reasonList(items: Ending[])}
  {#if items.length}
    {@const top = Math.max(...items.map(({ count }) => count))}
    <ul class="reasons" role="list">
      {#each items as item (item.kind)}
        <li>
          <span>{reasons[item.kind]}</span><b>{item.count}</b>
          <span class="reason-bar" aria-hidden="true">
            <span style:width={`${(100 * item.count) / top}%`}></span>
          </span>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">まだありません。</p>
  {/if}
{/snippet}

{#snippet seatStats()}
  <StatsPanel
    title={four ? "席ごと" : "先手と後手"}
    note={ranked ? "平均順位が小さいほど上位です。" : undefined}
  >
    <ul class="rows" role="list">
      {#each stats.turns as { order, results } (order)}
        {@const mark = marks?.[order - 1]}
        {@const total = sum(results)}
        {@const placed = results.filter(({ result }) => typeof result === "number")}
        {@const weighted = placed.reduce((n, { result, count }) => n + Number(result) * count, 0)}
        {@const placedTotal = sum(placed)}
        <li>
          <div class="row-head">
            {#if mark}
              <span class="seat-mark" aria-hidden="true">
                {#if mark.kind === "direction"}
                  <DirectionBadge direction={mark.name} />
                {:else}
                  <StoneBadge color={mark.color} />
                {/if}
              </span>
              <strong class:visually-hidden={mark.kind === "direction"}>{mark.name}</strong>
              <small class="turn-order">{order}番手</small>
            {:else}
              <strong>{four ? `${order}番手` : names[order - 1]}</strong>
            {/if}
            <span>{total}局</span>
            <span class="row-rate">
              {#if ranked}平均 <b>{placedTotal ? (weighted / placedTotal).toFixed(2) : "–"}</b>位
              {:else}勝率 <b>
                  {total < 5 ? "–" : headlineRate(game?.seats ?? 2, stats.mode, results).value}
                </b>{/if}
            </span>
          </div>
          <ResultsBar buckets={results} legend={false} />
          {#if !ranked}
            <span class="row-counts">
              {record(countOf(results, "win"), countOf(results, "loss"), countOf(results, "draw"))}
            </span>
          {:else}
            <span class="visually-hidden">
              {results.map(({ result, count }) => `${resultLabel(result)} ${count}局`).join("、")}
            </span>
          {/if}
        </li>
      {/each}
    </ul>
    {#if ranked}
      <ul class="legend" role="list">
        {#each rankColors as color, index (color)}
          <li>
            <span class="legend-dot" style:background={`var(${color})`}></span>{index + 1}位
          </li>
        {/each}
        {#if countOf(stats.results, "draw") > 0}
          <li><span class="legend-dot" style:background="var(--c-mypage-draw)"></span>引き分け</li>
        {/if}
      </ul>
    {/if}
    {#if unknownTurns > 0}
      <p class="turn-note">手番が分からない {unknownTurns} 局は数えていません。</p>
    {/if}
  </StatsPanel>
{/snippet}

{#if stats.total === 0}
  <div class="empty">
    {#if stats.period === "all"}
      <p class="muted lobby-note">{game?.name ?? stats.gameId}の対局はまだありません。</p>
      <Button href="/" variant="primary">ロビーへ</Button>
    {:else}
      <p class="muted">この期間の対局はありません。</p>
    {/if}
  </div>
{/if}

<div class="stats" class:two-columns={stats.total > 0}>
  <div class="column">
    {#if stats.total > 0}
      <dl class="tiles" class:three={tiles.length === 3} aria-label="戦績の概要">
        {#each tiles as tile (tile.label)}
          <div class="tile">
            <dt>{tile.label}</dt>
            <dd>
              <b>{tile.value}</b>{#if tile.unit}<small>{tile.unit}</small>{/if}
            </dd>
            <dd class="sub">{tile.sub ?? ""}</dd>
          </div>
        {/each}
      </dl>
    {/if}
    {#if chart}
      <StatsPanel title="レートの推移">
        <RatingChart rating={chart} period={stats.period} {now} />
      </StatsPanel>
    {/if}
    {#if stats.total > 0 && !seatsOnRight}
      {@render seatStats()}
    {/if}
  </div>
  {#if stats.total > 0}
    <div class="column">
      {#if seatsOnRight}
        {@render seatStats()}
      {/if}
      {#if stats.endings.kind === "two"}
        {@const note = [...stats.endings.win, ...stats.endings.loss].some(
          ({ kind }) => kind === "unknown",
        )
          ? "「途中で抜けた」は、抜けた理由が残っていない対局です。"
          : undefined}
        <StatsPanel title="勝ち方と負け方" {note}>
          <div class="split">
            <div>
              <h3>勝ち <small>{countOf(stats.results, "win")}局</small></h3>
              {@render reasonList(stats.endings.win)}
            </div>
            <div>
              <h3>負け <small>{countOf(stats.results, "loss")}局</small></h3>
              {@render reasonList(stats.endings.loss)}
            </div>
          </div>
        </StatsPanel>
      {:else}
        <StatsPanel title="脱落したとき" note="最後まで残れなかった局の、抜けた理由です。">
          {@render reasonList(stats.endings.eliminated)}
        </StatsPanel>
      {/if}

      {#if stats.opponents.length}
        <StatsPanel title="よく対局した相手" note="対局の多い 5 人です。退会した人は出しません。">
          <ul class="opponents" role="list">
            {#each stats.opponents as opponent}
              <li>
                <div class="player">
                  <Avatar
                    ringSpace
                    kind="human"
                    premium={opponent.premium}
                    {...avatarImage(opponent.avatar)}
                  />
                  {#if opponent.accountId}
                    <a class="name" href={`/users/${encodeURIComponent(opponent.accountId)}`}>
                      <FitText text={opponent.name} wrap /><PremiumNameSuffix
                        premium={opponent.premium}
                      />
                    </a>
                  {:else}
                    <span class="name">
                      <FitText text={opponent.name} wrap /><PremiumNameSuffix
                        premium={opponent.premium}
                      />
                    </span>
                  {/if}
                </div>
                <span class="games">{opponent.games}局</span>
                <div class="opponent-bar">
                  <ResultsBar
                    legend={false}
                    buckets={[
                      { result: "win", count: opponent.win },
                      { result: "draw", count: opponent.draw },
                      { result: "loss", count: opponent.loss },
                    ]}
                  />
                </div>
                <span class="record">{record(opponent.win, opponent.loss, opponent.draw)}</span>
              </li>
            {/each}
          </ul>
        </StatsPanel>
      {/if}
    </div>
  {/if}
</div>

<p class="foot">人どうしの対局、レート戦、大会の記録です。</p>

<style>
  .stats,
  .column {
    display: grid;
    gap: var(--s3);
  }
  .column {
    align-content: start;
    min-width: 0;
  }
  @media (min-width: 1024px) {
    .two-columns {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--s4);
      align-items: start;
    }
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-rows: 1fr;
    gap: var(--s2);
    margin: 0;
  }
  .tiles.three {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  @media (min-width: 600px) {
    .tiles:not(.three) {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
  .tile,
  .empty {
    min-width: 0;
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
  }
  .tile {
    display: grid;
    grid-template-rows: auto 1fr auto;
    gap: var(--s1);
    padding: var(--s3);
  }
  .tile dd {
    margin: 0;
  }
  .tile b {
    font-size: var(--fs-mypage-total);
    line-height: 1.15;
  }
  .tile small {
    margin-inline-start: var(--s1);
    font-size: var(--fs-note);
  }
  .tile dt,
  .tile small,
  .sub,
  .muted {
    color: var(--c-muted);
  }
  .tile dt,
  .sub {
    font-size: var(--fs-small);
  }
  .sub {
    min-height: 1.4em;
  }
  .empty {
    padding: var(--s4);
    margin-bottom: var(--s3);
  }
  .lobby-note {
    margin-bottom: var(--s2);
  }
  .muted {
    margin: 0;
    font-size: var(--fs-note);
  }
  .rows,
  .reasons,
  .opponents,
  .legend {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .rows,
  .opponents {
    display: grid;
    gap: var(--s3);
  }
  .tile,
  .rows,
  .opponents,
  .reasons {
    font-variant-numeric: tabular-nums;
  }
  .row-head {
    display: flex;
    align-items: baseline;
    gap: var(--s2);
    margin-bottom: var(--s1);
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .row-head strong,
  .row-head b {
    color: var(--c-text);
  }
  .seat-mark {
    display: inline-grid;
    align-self: center;
    flex: none;
    width: var(--stats-seat-badge-size);
    height: var(--stats-seat-badge-size);
    --seat-badge-font: calc(var(--stats-seat-badge-size) * 0.5);
  }
  .turn-order,
  .turn-note {
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .turn-note {
    margin: var(--s3) 0 0;
  }
  .row-rate {
    margin-inline-start: auto;
  }
  .row-rate b {
    font-size: var(--fs-count);
  }
  .row-counts {
    display: block;
    margin-top: var(--s1);
  }
  .row-counts,
  .legend,
  .foot {
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
    overflow: hidden;
    white-space: nowrap;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1) var(--s4);
    margin-top: var(--s3);
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: var(--s1);
  }
  .legend-dot {
    width: var(--mypage-legend-dot);
    height: var(--mypage-legend-dot);
    border-radius: 50%;
  }
  .split {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s4);
  }
  h3 {
    margin: 0 0 var(--s2);
    font-size: var(--fs-note);
  }
  h3 small {
    color: var(--c-muted);
    font-weight: normal;
  }
  .reasons {
    display: grid;
    gap: var(--s2);
    font-size: var(--fs-note);
  }
  .reasons li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--s1) var(--s2);
  }
  .reason-bar {
    grid-column: 1 / -1;
    height: var(--stats-reason-bar);
    border-radius: var(--r-pill);
    background: var(--c-row);
    overflow: hidden;
  }
  .reason-bar span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--c-chart-1);
  }
  .opponents li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--stats-opponent-count-width);
    grid-template-areas: "player games" "bar record";
    align-items: center;
    gap: var(--s1) var(--s3);
    font-size: var(--fs-note);
  }
  .player {
    grid-area: player;
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-width: 0;
    --avatar-size: var(--stats-opponent-avatar);
  }
  .name {
    min-width: 0;
    flex: 1;
  }
  a.name {
    color: var(--c-text);
    text-decoration-color: var(--c-border);
    text-underline-offset: var(--s1);
  }
  .games,
  .record {
    color: var(--c-muted);
    text-align: end;
  }
  .games {
    grid-area: games;
  }
  .record {
    grid-area: record;
    font-size: var(--fs-small);
  }
  .opponent-bar {
    grid-area: bar;
    padding-inline-start: calc(var(--stats-opponent-avatar) + var(--s2));
  }
  .foot {
    margin: var(--s4) 0 0;
  }
</style>
