<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 石の盤で使う色。
  import "./stone.css";
  import BoardSquares from "@tetraboard/ui/BoardSquares";
  import { stoneLookStyle, useStoneLook } from "./look-context";
  import { setStoneShade } from "./shade";
  import Stone from "./Stone.svelte";
  import StoneDefs from "./StoneDefs.svelte";
  import type { BoardStone, Square } from "./types";

  let {
    size,
    stones = [],
    marks = [],
    lastMove,
    highlights = [],
    forbidden = [],
    label,
    onSquare,
  }: {
    size: number;
    stones?: readonly BoardStone[];
    marks?: readonly Square[];
    lastMove?: Square;
    highlights?: readonly Square[];
    /** 打てない点（五目並べの黒の禁手）。交点に × を描く。 */
    forbidden?: readonly Square[];
    label?: (square: Square) => string;
    onSquare?: (square: Square) => void;
  } = $props();

  const look = useStoneLook();
  const shade = $props.id();
  setStoneShade(shade);

  const padding = 0.7;
  const edge = $derived(size - 1);
  const extent = $derived(edge + padding * 2);
  const lines = $derived(Array.from({ length: size }, (_, index) => index));
  const highlighted = $derived(new Set(highlights.map(({ x, y }) => y * size + x)));
  const stars = $derived(size === 15 ? [3, 7, 11] : []);
</script>

<div
  class="go-board"
  style={stoneLookStyle(look())}
  data-room-board
  style:--grid-inset={`${((padding - 0.5) / extent) * 100}%`}
>
  <svg viewBox={`0 0 ${extent} ${extent}`} aria-hidden="true">
    <StoneDefs id={shade} />
    <g transform={`translate(${padding} ${padding})`}>
      {#each lines as i (i)}
        <path d={`M${i} 0v${edge}M0 ${i}h${edge}`} class="line" />
      {/each}
      {#each stars as cx (cx)}
        {#each stars as cy (cy)}
          <circle {cx} {cy} r="0.09" class="star" />
        {/each}
      {/each}
      {#each stones as { x, y, color } (y * size + x)}
        <Stone {color} x={x - 0.46} y={y - 0.46} size={0.92} />
        {#if highlighted.has(y * size + x)}
          <circle cx={x} cy={y} r="0.415" class="highlight" />
        {/if}
      {/each}
      {#if lastMove}
        {#if look().vars["--stone-last-move-gap"]}
          <circle cx={lastMove.x} cy={lastMove.y} r="0.435" class="last-gap" />
        {/if}
        <circle cx={lastMove.x} cy={lastMove.y} r="0.49" class="last" />
      {/if}
      {#each forbidden as { x, y } (y * size + x)}
        <path
          d={`M${x - 0.17} ${y - 0.17}l0.34 0.34M${x + 0.17} ${y - 0.17}l-0.34 0.34`}
          class="forbidden"
        />
      {/each}
      {#each marks as { x, y } (y * size + x)}
        <circle cx={x} cy={y} r="0.12" class="dot" />
      {/each}
    </g>
  </svg>
  <BoardSquares {size} {label} {onSquare} />
</div>

<style>
  .go-board {
    position: relative;
    width: min(100%, var(--board-size, 100%));
    aspect-ratio: 1;
    border-radius: 6px;
    background: var(--c-grid-board);
    background-image: var(--stone-board-texture, none);
    box-shadow: var(--stone-board-shadow, 0 3px 12px rgb(0 40 20 / 18%));
    overflow: hidden;
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .line {
    fill: none;
    stroke: var(--c-grid-board-line);
    stroke-width: var(--stone-line-width, 0.04);
  }
  .star {
    fill: var(--c-grid-board-line);
  }
  .highlight {
    fill: none;
    stroke: #ffd34d;
    stroke-width: 0.09;
  }
  .forbidden {
    fill: none;
    stroke: var(--stone-forbidden, var(--c-danger));
    stroke-width: 0.08;
    stroke-linecap: round;
  }
  .dot {
    fill: var(--stone-dot, rgb(255 255 255 / 70%));
  }
  .last-gap {
    fill: none;
    stroke: var(--stone-last-move-gap);
    stroke-width: 0.05;
  }
  .last {
    fill: none;
    /* 最後の手の輪の色は、盤を置くゲームの側が --last-move-mark で渡す（ADR 0082） */
    stroke: var(--stone-last-move, var(--last-move-mark, #ffd34d));
    stroke-width: 0.08;
  }
</style>
