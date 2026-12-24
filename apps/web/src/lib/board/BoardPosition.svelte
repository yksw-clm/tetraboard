<script lang="ts">
  import { recoverImages } from "#lib/images/recovery.ts";
  import Board from "@tetraboard/shogi-ui/Board";
  import { provideShogiLook, standardLook } from "@tetraboard/shogi-ui/look";
  import CellBoard from "@tetraboard/stone-ui/CellBoard";
  import GridBoard from "@tetraboard/stone-ui/GridBoard";
  import type { Position } from "./position";

  let { position }: { position: Position } = $props();
  provideShogiLook(() => standardLook);
</script>

<div class="position" {@attach recoverImages()} aria-hidden="true">
  {#if position.kind === "shogi"}
    <Board pieces={position.pieces} />
  {:else if position.kind === "reversi"}
    <CellBoard size={8} stones={position.pieces} />
  {:else}
    <GridBoard size={15} stones={position.pieces} />
  {/if}
</div>

<style>
  .position {
    width: 100%;
    max-width: var(--board-position-width);
    aspect-ratio: 1;
    overflow: hidden;
    border-radius: var(--r-button);
  }
  @media (min-width: 1024px) {
    .position {
      max-width: var(--board-position-width-desktop);
    }
  }
</style>
