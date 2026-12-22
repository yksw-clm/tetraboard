<script lang="ts">
  import type { Advantage } from "./protocol";
  import { advantageGraphLabel, advantageHeight, type advantageSwings } from "./points";

  let {
    points,
    swings,
    step,
    last,
    go,
    height,
    compact = false,
    failed,
  }: {
    points: readonly (Advantage | null)[];
    swings: ReturnType<typeof advantageSwings>;
    step: number;
    last: number;
    go: (step: number) => void;
    height: number;
    compact?: boolean;
    failed: boolean;
  } = $props();

  const inset = 6;
  const labelWidth = $derived(compact ? inset : 23);
  let width = $state(0);
  const plot = $derived(Math.max(1, width - labelWidth - inset));
  const x = (index: number) => labelWidth + (index / Math.max(1, last)) * plot;
  const y = (score: number) => height / 2 - (height / 2 - inset) * advantageHeight(score);
  const line = $derived(
    points
      .map((point, index) =>
        point ? `${points[index - 1] ? "L" : "M"} ${x(index)} ${y(point.score)}` : "",
      )
      .join(" "),
  );
  const current = $derived(points[step]);
  const pending = $derived(points.length === 0 ? labelWidth : x(points.length - 1));

  function seek(event: PointerEvent) {
    const box = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
    const ratio = (event.clientX - box.left - labelWidth) / plot;
    go(Math.max(0, Math.min(last, Math.round(ratio * last))));
  }

  function start(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0) return;
    (event.currentTarget as SVGSVGElement).setPointerCapture(event.pointerId);
    seek(event);
  }

  function move(event: PointerEvent) {
    if ((event.currentTarget as SVGSVGElement).hasPointerCapture(event.pointerId)) seek(event);
  }
</script>

<div bind:clientWidth={width}>
  <svg
    role="img"
    aria-label={advantageGraphLabel(points, last + 1, failed)}
    {height}
    onpointerdown={start}
    onpointermove={move}
  >
    {#if !compact}
      <text x="3" y="13">黒</text>
      <text x="3" y={height - 4}>白</text>
    {/if}
    {#if points.length <= last}
      <rect class="pending" x={pending} width={Math.max(0, x(last) - pending)} {height} />
    {/if}
    <line class="zero" x1={labelWidth} x2={x(last)} y1={height / 2} y2={height / 2} />
    <line class="current-line" x1={x(step)} x2={x(step)} y1="0" y2={height} />
    <path class="line" d={line} />
    {#each swings as swing (swing.step)}
      {@const point = points[swing.step]}
      {#if point}
        <circle class="swing" cx={x(swing.step)} cy={y(point.score)} r="3.5" />
      {/if}
    {/each}
    {#if current}
      <circle class="current" cx={x(step)} cy={y(current.score)} r="4" />
    {/if}
  </svg>
</div>

<style>
  svg {
    display: block;
    width: 100%;
    touch-action: pan-y;
    cursor: crosshair;
  }
  text {
    fill: var(--c-muted);
    font-size: var(--fs-small);
    user-select: none;
  }
  .pending {
    fill: var(--c-border);
    opacity: 0.35;
  }
  .zero {
    stroke: var(--c-border);
    stroke-dasharray: 3 3;
  }
  .current-line {
    stroke: var(--c-muted);
  }
  .line {
    fill: none;
    stroke: var(--c-chart-1);
    stroke-width: 2px;
    stroke-linejoin: round;
  }
  .swing {
    fill: var(--c-surface);
    stroke: var(--c-chart-2);
    stroke-width: 2px;
  }
  .current {
    fill: var(--c-chart-1);
    stroke: var(--c-surface);
    stroke-width: 1.5px;
  }
</style>
