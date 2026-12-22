<script lang="ts" module>
  export interface ChartSeries {
    readonly name: string;
    readonly values: readonly (number | null)[];
    readonly color: string;
    /** 色だけで見分けないよう、2 本目の線は破線にする。 */
    readonly dashed?: boolean;
    /** 週の途中から数え始めた出来事の数なら true。その週の点を、今週と同じく白抜きにする。 */
    readonly fromEvents?: boolean;
  }
</script>

<script lang="ts">
  import {
    axisMax,
    formatCount,
    formatRate,
    latestFull,
    lineRuns,
    weekLabel,
    type NumbersWeek,
  } from "#lib/admin/numbers.ts";

  interface Props {
    id: string;
    title: string;
    source: string;
    weeks: readonly NumbersWeek[];
    series: readonly ChartSeries[];
    percent?: boolean;
  }

  let { id, title, source, weeks, series, percent = false }: Props = $props();

  const width = 320;
  const height = 130;
  const pad = { left: 40, right: 8, top: 10, bottom: 22 };
  const max = $derived(
    axisMax(
      series.flatMap(({ values }) => values),
      percent,
    ),
  );
  const empty = $derived(series.every(({ values }) => values.every((value) => value === null)));
  const last = $derived(weeks.length - 1);
  const partialLast = $derived(weeks[last]?.partial ?? false);

  function x(index: number) {
    return pad.left + (index * (width - pad.left - pad.right)) / Math.max(1, last);
  }
  function y(value: number) {
    return pad.top + (1 - value / max) * (height - pad.top - pad.bottom);
  }
  function format(value: number | null) {
    return percent ? formatRate(value) : formatCount(value);
  }
  function points(indexes: readonly number[], values: readonly (number | null)[]) {
    return indexes.map((index) => `${x(index)},${y(values[index] ?? 0)}`).join(" ");
  }

  const description = $derived(
    series
      .map(({ name, values }) => {
        const latest = latestFull(weeks, values);
        return latest
          ? `${name}は ${weekLabel(latest.start)} の週に ${format(latest.value)}`
          : `${name}はまだありません`;
      })
      .join("。"),
  );
</script>

<section class="admin-panel chart" aria-labelledby={id}>
  <h2 {id}>{title} <span class="admin-chip">{source}</span></h2>
  <ul class="legend">
    {#each series as { name, values, color, dashed } (name)}
      {@const latest = latestFull(weeks, values)}
      <li>
        <svg width="24" height="10" aria-hidden="true">
          <line
            x1="0"
            y1="5"
            x2="24"
            y2="5"
            stroke={color}
            stroke-width="2.5"
            stroke-dasharray={dashed ? "5 3" : undefined}
          />
        </svg>
        {name}
        <strong>{latest ? format(latest.value) : "—"}</strong>
        {#if latest}<span class="admin-muted">（{weekLabel(latest.start)} の週）</span>{/if}
      </li>
    {/each}
  </ul>
  <svg
    class="plot"
    viewBox={`0 0 ${width} ${height}`}
    role="img"
    aria-label={`${title}の週ごとの線グラフ。${description}。数字は表のタブで読めます。`}
  >
    {#each [0, 0.5, 1] as fraction (fraction)}
      <line
        class="grid"
        x1={pad.left}
        x2={width - pad.right}
        y1={y(max * fraction)}
        y2={y(max * fraction)}
      />
      <!-- 数のグラフで目盛りが整数にならないときと、値が 1 つもないときは、目盛りの数を出さない。 -->
      {#if !empty && (percent || Number.isInteger(max * fraction))}
        <text class="axis" x={pad.left - 6} y={y(max * fraction) + 4} text-anchor="end">
          {format(max * fraction)}
        </text>
      {/if}
    {/each}
    {#if empty}
      <text class="axis" x={(pad.left + width - pad.right) / 2} y={height / 2} text-anchor="middle">
        まだありません
      </text>
    {/if}
    {#each weeks as week, index (week.start)}
      {#if index % 2 === 1 || index === last}
        <text
          class="axis"
          x={x(index)}
          y={height - 6}
          text-anchor={index === last ? "end" : "middle"}
        >
          {week.partial ? "今週" : weekLabel(week.start)}
        </text>
      {/if}
    {/each}
    {#each series as { name, values, color, dashed, fromEvents } (name)}
      {@const runs = lineRuns(values, partialLast)}
      {#each runs.full as run (run[0])}
        <polyline
          points={points(run, values)}
          fill="none"
          stroke={color}
          stroke-width="2.5"
          stroke-dasharray={dashed ? "6 4" : undefined}
          stroke-linejoin="round"
        />
      {/each}
      {#if runs.partial}
        <polyline
          class="partial"
          points={points(runs.partial, values)}
          fill="none"
          stroke={color}
          stroke-width="2"
          stroke-dasharray="2 4"
        />
      {/if}
      {#each values as value, index (index)}
        {#if value !== null}
          <circle
            cx={x(index)}
            cy={y(value)}
            r="3.5"
            fill={weeks[index]?.partial || (fromEvents && weeks[index]?.eventsFromMidweek)
              ? "var(--c-surface)"
              : color}
            stroke={color}
            stroke-width="1.5"
          />
        {/if}
      {/each}
    {/each}
  </svg>
</section>

<style>
  h2 {
    display: flex;
    align-items: center;
    gap: var(--s2);
    margin: 0 0 var(--s3);
    font-size: var(--fs-label);
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1) var(--s4);
    margin: 0 0 var(--s2);
    padding: 0;
    list-style: none;
    font-size: var(--fs-label);
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  .plot {
    display: block;
    width: 100%;
    height: auto;
  }
  .grid {
    stroke: var(--c-border);
    stroke-width: 1;
  }
  .axis {
    fill: var(--c-muted);
    font-size: 10px;
  }
  .partial {
    opacity: 0.6;
  }
</style>
