<script lang="ts">
  type Square = { x: number; y: number };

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
  <!-- 番でないときも盤を読めるよう、押せないマスは aria-disabled のボタンにする（ADR 0058）。
       disabled にしないのは、置いた直後に押したボタンからフォーカスが外れないようにするため。
       tabindex="-1" でタブの順からは外す。 -->
  <div class="squares" role="group" aria-label="盤" style:--cell-count={size}>
    {#each squares as square (square.y * size + square.x)}
      <button
        type="button"
        aria-disabled={onSquare ? undefined : "true"}
        tabindex={onSquare ? undefined : -1}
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
  button[aria-disabled="true"] {
    cursor: default;
  }
  button:focus-visible {
    outline-offset: calc(-1 * var(--bw-strong));
  }
</style>
