<script lang="ts">
  import type { RatingSummary, StatsPeriod } from "../detailed-stats.ts";

  let { rating, period, now }: { rating: RatingSummary; period: StatsPeriod; now: number } =
    $props();
  const day = 86_400_000;
  const japanOffset = 9 * 3_600_000;
  const date = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const first = $derived(rating.points[0]);
  const last = $derived(rating.points.at(-1));
  const end = $derived(Math.max(now, last?.at ?? now));
  const start = $derived(
    Math.min(
      end - 1,
      period === "all" ? (first?.at ?? now) : now - (period === "year" ? 365 : 91) * day,
    ),
  );
  const values = $derived([
    ...rating.points.map((point) => point.rating),
    ...(rating.peak ? [rating.peak.rating] : []),
  ]);
  const minimum = $derived(Math.min(...rating.points.map((point) => point.rating)));
  const peakDate = $derived(rating.peak ? date.format(rating.peak.at) : null);
  const low = $derived(Math.floor((Math.min(...values) - 10) / 50) * 50);
  const high = $derived(Math.ceil((Math.max(...values) + 10) / 50) * 50);
  const x = (at: number) => (100 * (at - start)) / (end - start);
  const y = (value: number) => 100 - (100 * (value - low)) / (high - low);
  const line = $derived(
    rating.points.map(({ at, rating: value }) => `${x(at)},${y(value)}`).join(" "),
  );
  const ticks = $derived.by(() => {
    const span = (end - start) / (30 * day);
    const step = span > 18 ? 6 : span > 6 ? 3 : 1;
    const month = new Date(start + japanOffset);
    month.setUTCHours(0, 0, 0, 0);
    month.setUTCDate(1);
    const months: { at: number; label: string }[] = [];
    for (let at = month.getTime() - japanOffset; at < end; at = month.getTime() - japanOffset) {
      const index = month.getUTCMonth();
      if (at > start && index % step === 0) {
        months.push({ at, label: index === 0 ? `${month.getUTCFullYear()}年` : `${index + 1}月` });
      }
      month.setUTCMonth(index + 1);
    }
    return months;
  });
</script>

{#if rating.points.length < 2 || !first || !last}
  <p>レート戦が 2 局になると線を出します。</p>
{:else}
  <figure>
    <div class="plot">
      <span class="axis high" aria-hidden="true">{high}</span>
      <span class="axis low" aria-hidden="true">{low}</span>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        role="img"
        aria-label={`今 ${rating.current ?? last.rating}、${rating.peak ? `最高 ${rating.peak.rating}（${peakDate}）、` : ""}最低 ${minimum}`}
      >
        {#each ticks as tick (tick.at)}
          <line
            x1={x(tick.at)}
            x2={x(tick.at)}
            y1="0"
            y2="100"
            vector-effect="non-scaling-stroke"
          />
        {/each}
        <polyline
          points={line}
          fill="none"
          stroke="var(--c-chart-1)"
          stroke-width="2"
          stroke-linejoin="round"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <span class="dot current" style:left={`${x(last.at)}%`} style:top={`${y(last.rating)}%`}
      ></span>
      {#if rating.peak}
        <span
          class="dot peak"
          style:left={`${x(rating.peak.at)}%`}
          style:top={`${y(rating.peak.rating)}%`}
        ></span>
      {/if}
    </div>
    <div class="ticks" aria-hidden="true">
      {#each ticks as tick (tick.at)}
        <span style:left={`${x(tick.at)}%`}>{tick.label}</span>
      {/each}
    </div>
    <figcaption>
      <span><b>{rating.current ?? last.rating}</b> 今</span>
      {#if rating.peak}
        <span>
          <i class="peak" aria-hidden="true"></i><b>{rating.peak.rating}</b> 最高（{peakDate}）
        </span>
      {/if}
    </figcaption>
  </figure>
{/if}

<style>
  figure,
  p {
    margin: 0;
  }
  p {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .plot {
    position: relative;
    height: var(--stats-chart-height);
    margin-inline: var(--stats-axis-width) var(--s2);
    border-bottom: var(--bw) solid var(--c-border);
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  line {
    stroke: var(--c-grid);
    stroke-width: 1;
  }
  .axis {
    position: absolute;
    inset-inline-start: calc(-1 * var(--stats-axis-width));
    width: var(--stats-axis-label-width);
    text-align: end;
    color: var(--c-muted);
    font-size: var(--fs-small);
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }
  .high {
    top: 0;
  }
  .low {
    bottom: 0;
  }
  .dot {
    position: absolute;
    transform: translate(-50%, -50%);
  }
  .dot,
  .peak {
    width: var(--stats-chart-dot);
    height: var(--stats-chart-dot);
    border-radius: 50%;
    border: var(--bw-strong) solid var(--c-chart-1);
    background: var(--c-surface);
  }
  .current {
    background: var(--c-chart-1);
  }
  .ticks {
    position: relative;
    height: var(--stats-tick-height);
    margin-inline: var(--stats-axis-width) var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .ticks span {
    position: absolute;
    top: var(--s1);
    transform: translateX(-50%);
    white-space: nowrap;
  }
  figcaption {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1) var(--s4);
    margin-top: var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-note);
    font-variant-numeric: tabular-nums;
  }
  figcaption span {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
  }
  figcaption b {
    color: var(--c-text);
    font-size: var(--fs-count);
  }
</style>
