<script lang="ts">
  import { recoverImages } from "#lib/images/recovery.ts";
  import Piece from "@tetraboard/shogi-ui/Piece";
  import { provideShogiLook, shogiLook, shogiLookStyle } from "@tetraboard/shogi-ui/look";

  let { id }: { id: string } = $props();
  const look = $derived(shogiLook(id));
  provideShogiLook(() => look);
</script>

<svg
  {@attach recoverImages()}
  class="swatch"
  viewBox="0 0 3 2"
  aria-hidden="true"
  style={shogiLookStyle(look)}
  style:background-image={look.board ? `url("${look.board}")` : undefined}
>
  <path d="M1 0v2 M2 0v2 M0 1h3" />
  <Piece kind="king" />
  <Piece kind="rook" x={1} promoted />
  <Piece kind="pawn" x={2} />
  <Piece kind="silver" y={1} angle={90} />
  <Piece kind="bishop" x={2} y={1} angle={180} />
</svg>

<style>
  .swatch {
    display: block;
    width: 100%;
    border: 1px solid var(--c-wood-border, #c9a058);
    border-radius: var(--r-chip);
    background-color: var(--c-wood, #e2a62c);
    background-size: cover;
  }
  path {
    fill: none;
    stroke: var(--c-wood-line, #3a2a10);
    stroke-width: var(--shogi-grid-width, 0.02);
  }
</style>
