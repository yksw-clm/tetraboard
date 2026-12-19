<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 石の盤で使う色。
  import "./stone.css";
  import Stone from "./Stone.svelte";
  import type { BoardStone, Square } from "./types";

  let {
    size,
    stones = [],
    marks = [],
    lastMove,
    label,
    onSquare,
  }: {
    size: number;
    stones?: readonly BoardStone[];
    marks?: readonly Square[];
    lastMove?: Square;
    label?: (square: Square) => string;
    onSquare?: (square: Square) => void;
  } = $props();

  const padding = 0.18;
  const extent = $derived(size + padding * 2);
  const lines = $derived(Array.from({ length: size - 1 }, (_, index) => index + 1));
  const stars = $derived(size > 4 ? [2, size - 2] : []);
  const squares = $derived(
    Array.from({ length: size * size }, (_, index) => ({
      x: index % size,
      y: Math.floor(index / size),
    })),
  );
</script>

<div
  class="stone-board"
  data-room-board
  style:--grid-inset={`${(padding / extent) * 100}%`}
  style:--cell-count={size}
>
  <svg viewBox={`0 0 ${extent} ${extent}`} aria-hidden="true">
    <g transform={`translate(${padding} ${padding})`}>
      <rect width={size} height={size} class="line rim" />
      {#each lines as i (i)}
        <path d={`M${i} 0v${size}M0 ${i}h${size}`} class="line" />
      {/each}
      {#each stars as cx (cx)}
        {#each stars as cy (cy)}
          <circle {cx} {cy} r="0.07" class="star" />
        {/each}
      {/each}
      {#each stones as { x, y, color } (y * size + x)}
        <Stone {color} x={x + 0.04} y={y + 0.04} size={0.92} />
      {/each}
      {#if lastMove}
        <circle cx={lastMove.x + 0.5} cy={lastMove.y + 0.5} r="0.1" class="last" />
      {/if}
      {#each marks as { x, y } (y * size + x)}
        <circle cx={x + 0.5} cy={y + 0.5} r="0.12" class="dot" />
      {/each}
    </g>
  </svg>
  {#if onSquare}
    <div class="squares">
      {#each squares as square (square.y * size + square.x)}
        <button
          type="button"
          aria-label={label?.(square) ?? `${square.x + 1}, ${square.y + 1}`}
          onclick={() => onSquare?.(square)}
        ></button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .stone-board {
    position: relative;
    width: min(100%, var(--board-size, 100%));
    aspect-ratio: 1;
    border-radius: 6px;
    background: var(--c-felt);
    box-shadow: 0 3px 12px rgb(0 40 20 / 18%);
    overflow: hidden;
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .line {
    fill: none;
    stroke: var(--c-felt-line);
    stroke-width: 0.025;
  }
  .rim {
    stroke-width: 0.04;
  }
  .star {
    fill: var(--c-felt-line);
  }
  .dot {
    fill: rgb(255 255 255 / 70%);
  }
  .last {
    fill: #ffd34d;
    stroke: rgb(0 0 0 / 35%);
    stroke-width: 0.02;
  }
  .squares {
    position: absolute;
    inset: var(--grid-inset);
    display: grid;
    grid-template: repeat(var(--cell-count), 1fr) / repeat(var(--cell-count), 1fr);
  }
  button {
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
  }
  button:focus-visible {
    outline-offset: calc(-1 * var(--bw-strong));
  }
</style>
