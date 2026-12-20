<script lang="ts">
  import type { Square } from "./types";

  let {
    size,
    label,
    onSquare,
  }: {
    size: number;
    label?: (square: Square) => string;
    onSquare?: (square: Square) => void;
  } = $props();

  const squares = $derived(
    Array.from({ length: size * size }, (_, index) => ({
      x: index % size,
      y: Math.floor(index / size),
    })),
  );
</script>

{#if label || onSquare}
  <div class="squares">
    {#each squares as square (square.y * size + square.x)}
      <button
        type="button"
        disabled={!onSquare}
        aria-label={label?.(square) ?? `${square.x + 1}, ${square.y + 1}`}
        onclick={() => onSquare?.(square)}
      ></button>
    {/each}
  </div>
{/if}

<style>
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
  button:not(:focus-visible) {
    outline: none;
  }
  button:disabled {
    cursor: default;
  }
  button:focus-visible {
    outline-offset: calc(-1 * var(--bw-strong));
  }
</style>
