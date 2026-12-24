<script lang="ts">
  import { recoverImages } from "#lib/images/recovery.ts";
  import Piece from "@tetraboard/shogi-ui/Piece";
  import type { Tactic } from "@tetraboard/four-shogi/tactics-table";

  let { tactic }: { tactic?: Tactic | undefined } = $props();
  const top = 5;
  const rows = 4;
  const pad = 0.18;
</script>

<span class="mini" {@attach recoverImages()} class:hidden={!tactic} aria-hidden="true">
  <svg viewBox={`0 0 ${9 + 2 * pad} ${rows + 2 * pad}`} aria-hidden="true">
    <rect width={9 + 2 * pad} height={rows + 2 * pad} rx=".25" class="wood" />
    <g transform={`translate(${pad} ${pad})`}>
      {#each Array.from({ length: 10 }, (_, i) => i) as i (i)}
        <path d={`M${i} 0v${rows}`} class="line" />
      {/each}
      {#each Array.from({ length: rows + 1 }, (_, i) => i) as i (i)}
        <path d={`M0 ${i}h9`} class="line" />
      {/each}
      {#if tactic}
        {#each tactic.pieces as { kind, square } (`${square.x},${square.y}`)}
          <Piece {kind} x={square.x + 0.05} y={square.y - top + 0.05} size={0.9} />
        {/each}
      {/if}
    </g>
  </svg>
  {#if !tactic}<span class="q">?</span>{/if}
</span>

<style>
  .mini {
    --c-piece: var(--c-shogi-piece);
    display: block;
    position: relative;
    width: 100%;
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
  }
  .wood {
    fill: var(--c-shogi-wood);
  }
  .line {
    stroke: var(--c-shogi-wood-line);
    stroke-width: 0.03;
    fill: none;
  }
  .hidden .wood {
    fill: var(--c-row);
  }
  .hidden .line {
    stroke: var(--c-border);
  }
  .q {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--c-muted);
    font-size: var(--fs-lobby-title);
    font-weight: var(--fw-strong);
  }
</style>
