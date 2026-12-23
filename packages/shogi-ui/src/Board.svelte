<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 将棋の表示で使う CSS。
  import "./shogi.css";
  import BoardSquares from "@tetraboard/ui/BoardSquares";
  import { shogiLookStyle, useShogiLook } from "./look";
  import Piece from "./Piece.svelte";
  type Square = { x: number; y: number };
  type Cell = Square & {
    kind: string;
    angle: number;
    promoted?: boolean;
    /** 脱落した陣営の駒。王は文字のない裏王で、取れないので薄くしない。ほかの駒は取れるので薄くする。 */
    eliminated?: boolean;
    variant?: "jewel";
  };
  const look = useShogiLook();
  let {
    pieces = [],
    marks = [],
    selected,
    lastMove,
    check,
    hints = [],
    label,
    onSquare,
  }: {
    pieces?: readonly Cell[];
    marks?: readonly (Square & { forbidden?: boolean })[];
    selected?: Square;
    lastMove?: Square;
    check?: Square;
    hints?: readonly Square[];
    label?: (square: Square) => string;
    onSquare?: (square: Square) => void;
  } = $props();
  const lines = Array.from({ length: 10 }, (_, index) => index);
  const padding = 0.22;
  const cellCount = 9;
  const boardSize = cellCount + 2 * padding;
</script>

<div
  class="board shogi-board"
  style={shogiLookStyle(look())}
  data-room-board
  style:--grid-inset={`${(padding / boardSize) * 100}%`}
>
  <svg viewBox={`0 0 ${boardSize} ${boardSize}`} aria-hidden="true">
    {#if look().board}
      <image
        href={look().board}
        width={boardSize}
        height={boardSize}
        preserveAspectRatio="xMidYMid slice"
      />
    {/if}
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
        {@const dead = eliminated && piece.kind === "king"}
        <g class:eliminated={eliminated && !dead}>
          <Piece
            {...piece}
            variant={dead ? "blank" : piece.variant}
            x={x + 0.06}
            y={y + 0.06}
            size={0.88}
          />
        </g>
      {/each}
      {#each hints as hint (hint.y * 9 + hint.x)}
        <rect x={hint.x + 0.05} y={hint.y + 0.05} width=".9" height=".9" rx=".1" class="hint" />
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
  <BoardSquares size={cellCount} {label} {onSquare} />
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
    stroke-width: var(--shogi-grid-width, 0.022);
  }
  .rim {
    stroke-width: var(--shogi-rim-width, 0.035);
  }
  .selected {
    fill: none;
    stroke: var(--c-shogi-mark);
    stroke-width: 0.07;
  }
  .hint {
    fill: color-mix(in srgb, var(--c-hint) 14%, transparent);
    stroke: var(--c-hint);
    stroke-width: 0.08;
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
</style>
