<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 将棋の表示で使う CSS。
  import "./shogi.css";
  import { wood } from "./assets";
  import Piece from "./Piece.svelte";
  type Square = { x: number; y: number };
  type Cell = Square & {
    kind: string;
    angle: number;
    promoted?: boolean;
    eliminated?: boolean;
    variant?: "jewel";
  };
  let {
    pieces = [],
    marks = [],
    selected,
    lastMove,
    check,
    label,
    onSquare,
  }: {
    pieces?: readonly Cell[];
    marks?: readonly (Square & { forbidden?: boolean })[];
    selected?: Square;
    lastMove?: Square;
    check?: Square;
    label?: (square: Square) => string;
    onSquare?: (square: Square) => void;
  } = $props();
  const lines = Array.from({ length: 10 }, (_, index) => index);
  const padding = 0.22;
  const cellCount = 9;
  const boardSize = cellCount + 2 * padding;
  const squares = Array.from({ length: 81 }, (_, index) => ({
    x: index % 9,
    y: Math.floor(index / 9),
  }));
</script>

<div
  class="board shogi-board"
  data-room-board
  style:--grid-inset={`${(padding / boardSize) * 100}%`}
>
  <svg viewBox={`0 0 ${boardSize} ${boardSize}`} aria-hidden="true">
    <image href={wood} width={boardSize} height={boardSize} preserveAspectRatio="xMidYMid slice" />
    <g transform={`translate(${padding} ${padding})`}>
      {#if lastMove}<rect
          x={lastMove.x}
          y={lastMove.y}
          width="1"
          height="1"
          class="last-move"
        />{/if}
      <rect width={cellCount} height={cellCount} class="grid rim" />
      {#each lines.slice(1, -1) as index (index)}
        <path d={`M${index} 0v9 M0 ${index}h9`} class="grid" />
      {/each}
      {#if check}
        <rect x={check.x + 0.04} y={check.y + 0.04} width=".92" height=".92" class="check" />
      {/if}
      {#each pieces as { x, y, eliminated, ...piece } (y * 9 + x)}
        <g class:eliminated><Piece {...piece} x={x + 0.06} y={y + 0.06} size={0.88} /></g>
      {/each}
      {#if selected}<rect
          x={selected.x + 0.03}
          y={selected.y + 0.03}
          width=".94"
          height=".94"
          class="selected"
        />{/if}
      {#each marks as mark (mark.y * 9 + mark.x)}
        {#if mark.forbidden}
          <path class="forbidden" d={`M${mark.x + 0.35} ${mark.y + 0.35}l.3 .3m0 -.3l-.3 .3`} />
        {:else}<circle cx={mark.x + 0.5} cy={mark.y + 0.5} r=".13" />{/if}
      {/each}
    </g>
  </svg>
  {#if onSquare}
    <div class="squares">
      {#each squares as square (square.y * 9 + square.x)}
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
  .board {
    position: relative;
    width: min(100%, var(--board-size, 100%));
    aspect-ratio: 1;
    border-radius: var(--r-board);
    overflow: hidden;
    background: var(--c-wood);
    box-shadow: var(--shadow-board);
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .grid {
    fill: none;
    stroke: var(--c-wood-line);
    stroke-width: 0.022;
  }
  .rim {
    stroke-width: 0.035;
  }
  .selected {
    fill: none;
    stroke: var(--c-accent);
    stroke-width: 0.07;
  }
  .last-move {
    fill: var(--c-last-move);
  }
  .check {
    fill: rgb(179 38 30 / 18%);
    stroke: var(--c-danger);
    stroke-width: 0.07;
  }
  .eliminated {
    opacity: 0.6;
  }
  circle {
    fill: var(--c-target);
  }
  .forbidden {
    stroke: var(--c-danger);
    stroke-width: 0.055;
  }
  .squares {
    position: absolute;
    inset: var(--grid-inset);
    display: grid;
    grid-template: repeat(9, 1fr) / repeat(9, 1fr);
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
