<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Trophy from "@tetraboard/ui/Trophy";
  import PlayerName from "./PlayerName.svelte";
  import { averageLabel, pointsLabel, tieNotes, type StandingRow } from "./display.ts";

  let { rows, gameId, limit }: { rows: StandingRow[]; gameId: string; limit?: number } = $props();
  const uid = $props.id();
  const shogi = $derived(gameId === "four-shogi");
  const firsts = $derived(rows.some((row) => row.firsts !== undefined));
  const knockouts = $derived(shogi && rows.some((row) => row.knockouts !== undefined));
  const averages = $derived(rows.some((row) => row.rankSum !== undefined));
  const expandable = $derived(knockouts || averages);
  const columns = $derived(
    4 + Number(firsts) + Number(knockouts) + Number(averages) + Number(expandable),
  );
  const notes = $derived(tieNotes(rows, gameId));

  let all = $state(false);
  let opened = $state<Record<string, boolean>>({});
  const limited = $derived(!all && limit !== undefined && limit < rows.length);
  const top = $derived(limited ? rows.slice(0, limit) : rows);
  const own = $derived(limited ? rows.slice(limit).find((row) => row.own) : undefined);

  function detail(row: StandingRow) {
    const stats = [];
    if (shogi && row.knockouts !== undefined) stats.push(`撃破 ${row.knockouts}`);
    if (row.rankSum !== undefined) stats.push(`平均順位 ${averageLabel(row.rankSum, row.games)}`);
    return stats.join("・");
  }
</script>

{#snippet standing(row: StandingRow, index: number)}
  {@const stats = detail(row)}
  {@const expanded = opened[row.key] ?? false}
  {@const detailId = `${uid}-${index}`}
  <tr class:own={row.own} aria-current={row.own ? "true" : undefined}>
    <td class="place">
      <strong
        class="rank"
        class:first={row.rank === 1}
        class:second={row.rank === 2}
        class:third={row.rank === 3}
      >
        {row.rank}
      </strong>
    </td>
    <td class="identity">
      <PlayerName player={row.player} />
      {#if row.previousWinner}
        <span class="winner-badge"><Trophy />前回優勝</span>
      {/if}
    </td>
    <td>{row.games}</td>
    {#if firsts}<td>{row.firsts ?? ""}</td>{/if}
    {#if knockouts}<td class="desktop">{row.knockouts ?? ""}</td>{/if}
    {#if averages}<td class="desktop">
        {row.rankSum === undefined ? "" : averageLabel(row.rankSum, row.games)}
      </td>{/if}
    <td class="points">
      <strong>{pointsLabel(row.units)}</strong>
      {#if notes.has(row.key)}<span class="tie-note">{notes.get(row.key)}</span>{/if}
    </td>
    {#if expandable}
      <td class="mobile toggle">
        {#if stats}
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={detailId}
            aria-label={`${row.player.name}の成績を${expanded ? "閉じる" : "開く"}`}
            onclick={() => (opened[row.key] = !expanded)}
          >
            <span aria-hidden="true">{expanded ? "▴" : "▾"}</span>
          </button>
        {/if}
      </td>
    {/if}
  </tr>
  {#if stats}
    <tr class="mobile details" class:own={row.own} id={detailId} hidden={!expanded}>
      <td colspan={columns}>{stats}</td>
    </tr>
  {/if}
{/snippet}

<div class="panel">
  <table aria-label="大会の順位表">
    <thead>
      <tr>
        <th class="place" scope="col">順位</th>
        <th class="identity" scope="col">名前</th>
        <th scope="col">局</th>
        {#if firsts}<th scope="col">1位</th>{/if}
        {#if knockouts}<th class="desktop" scope="col">撃破</th>{/if}
        {#if averages}<th class="desktop" scope="col">平均順位</th>{/if}
        <th scope="col" aria-sort="descending">点</th>
        {#if expandable}<th class="mobile toggle" scope="col" aria-label="詳細"></th>{/if}
      </tr>
    </thead>
    <tbody>
      {#each top as row, index (row.key)}
        {@render standing(row, index)}
      {/each}
      {#if own}
        <tr class="ellipsis"><td colspan={columns}>…</td></tr>
        {@render standing(own, top.length)}
      {/if}
    </tbody>
  </table>
</div>
<p class="rule">
  {shogi
    ? "点の多い順。同じ点なら撃破の多い順、それも同じなら平均順位（1 局ごとの順位の平均）の高い順。"
    : "点の多い順。同じ点なら平均順位（1 局ごとの順位の平均）の高い順。"}
</p>
{#if limited}
  <div class="more">
    <Button variant="ghost" onclick={() => (all = true)}>全員を見る（{rows.length}人）</Button>
  </div>
{/if}

<style>
  .panel {
    border-radius: var(--r-panel);
    overflow: hidden;
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  thead {
    background: var(--c-note-bg);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  tr {
    position: relative;
  }
  tbody tr {
    border-block-start: var(--bw) solid var(--c-border);
  }
  th,
  td {
    padding: var(--s2) var(--s1);
    text-align: end;
    white-space: nowrap;
  }
  th:last-child,
  td:last-child {
    padding-inline-end: var(--s2);
  }
  .place {
    text-align: center;
    padding-inline-start: var(--s2);
  }
  .identity {
    width: 100%;
    min-width: 0;
    white-space: normal;
    text-align: start;
    font-weight: var(--fw-strong);
  }
  .own {
    background: var(--c-own);
  }
  .rank {
    display: inline-grid;
    place-items: center;
    min-inline-size: var(--lobby-room-avatar);
    block-size: var(--lobby-room-avatar);
    border-radius: var(--r-pill);
    color: var(--c-muted);
    font-size: var(--fs-count);
  }
  .rank:is(.first, .second, .third) {
    color: var(--c-text);
  }
  .first {
    background: var(--c-crown);
  }
  .second {
    background: var(--c-mypage-rank-2);
  }
  .third {
    background: var(--c-mypage-rank-3);
  }
  .winner-badge {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    margin-inline-start: calc(var(--lobby-room-avatar) + var(--s1));
    padding-inline: var(--s1);
    border-radius: var(--r-chip);
    background: var(--c-note-bg);
    color: var(--c-gold-text);
    font-size: var(--fs-compact);
    white-space: nowrap;
    --trophy-size: var(--fs-compact);
  }
  /* 点は右の端で大きく出すので、左の局や 1位 の数とくっつかないように間を空ける。 */
  .points {
    padding-inline-start: var(--s4);
    min-inline-size: 4em;
  }
  .points strong {
    font-size: var(--fs-heading);
    line-height: 1.15;
  }
  .tie-note {
    display: block;
    color: var(--c-muted);
    font-size: var(--fs-compact);
    line-height: 1.15;
    white-space: normal;
    min-inline-size: 6em;
  }
  .toggle button {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--c-muted);
    font: inherit;
    cursor: pointer;
  }
  .toggle button::after {
    content: "";
    position: absolute;
    inset: 0;
  }
  .toggle button:focus-visible::after {
    outline: var(--bw-strong) solid currentColor;
    outline-offset: calc(-1 * var(--bw-strong));
  }
  .details td,
  .ellipsis td {
    text-align: start;
    color: var(--c-muted);
    font-size: var(--fs-note);
    padding-inline-start: var(--s4);
  }
  .details td {
    padding-inline-start: calc(2 * var(--lobby-room-avatar) + var(--s4));
  }
  .rule {
    margin: var(--s2) 0 0;
    font-size: var(--fs-small);
    color: var(--c-muted);
  }
  .more {
    display: grid;
    justify-items: center;
    margin-block-start: var(--s2);
  }
  @media (max-width: 1023px) {
    .desktop {
      display: none;
    }
  }
  @media (min-width: 1024px) {
    .mobile {
      display: none;
    }
    th,
    td {
      padding-inline: var(--s3);
    }
  }
</style>
