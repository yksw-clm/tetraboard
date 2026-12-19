<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 将棋の表示で使う CSS。
  import "./shogi.css";
  import { wood } from "./assets";
  import Piece from "./Piece.svelte";
  let {
    slots,
    angle = 0,
    vertical = false,
    selected,
    pick,
  }: {
    slots?: readonly { kind: string; name: string; count: number }[];
    angle?: number;
    vertical?: boolean;
    selected?: string;
    pick?: (kind: string) => void;
  } = $props();
</script>

<div class="stand shogi-stand" class:vertical style:--image={`url("${wood}")`}>
  {#each slots ?? [] as { kind, name, count } (kind)}
    <button
      type="button"
      hidden={count === 0}
      class:chosen={kind === selected}
      disabled={!pick || count === 0}
      aria-label={`${name} ${count}枚`}
      onclick={() => pick?.(kind)}
    >
      {#if count > 0}
        <svg viewBox="0 0 1 1" aria-hidden="true"><Piece {kind} {angle} /></svg>
        <span>{count}</span>
      {/if}
    </button>
  {/each}
</div>

<style>
  .stand {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--s1) 6px;
    width: 100%;
    height: 100%;
    background:
      var(--image) center / cover,
      var(--c-wood);
    border-radius: var(--r-stand);
    border: var(--bw) solid var(--c-wood-border);
    box-shadow: var(--shadow-stand);
  }
  .vertical {
    flex-direction: column;
  }
  button {
    width: var(--hand-size, var(--default-hand-size));
    height: var(--hand-size, var(--default-hand-size));
    max-width: 25%;
    padding: 0;
    border: 0;
    position: relative;
    background: transparent;
    border-radius: var(--r-chip);
  }
  button:not(:disabled) {
    cursor: pointer;
  }
  .vertical button {
    max-width: 100%;
    max-height: 25%;
  }
  .chosen {
    background: var(--c-selected);
  }
  button[hidden] {
    display: block;
    visibility: hidden;
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  span {
    position: absolute;
    right: 0;
    bottom: 0;
    width: var(--piece-count);
    height: var(--piece-count);
    display: grid;
    place-items: center;
    border-radius: 50%;
    border: var(--bw-strong) solid var(--c-wood);
    background: var(--c-text);
    color: var(--c-surface);
    font-size: var(--piece-count-font);
    font-weight: var(--fw-strong);
  }
  @media (max-width: 1023px) {
    .vertical {
      flex-direction: row;
    }
    .vertical button {
      max-width: 25%;
      max-height: 100%;
    }
  }
</style>
