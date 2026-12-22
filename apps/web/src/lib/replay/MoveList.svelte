<script lang="ts">
  import { observeResize } from "@tetraboard/ui/observe-resize";
  import type { MoveLabel } from "./moves";

  let {
    moves,
    step,
    go,
  }: {
    moves: readonly MoveLabel[];
    step: number;
    /** 手を選んで盤を戻す。ないとき（練習の対局中）は、一覧を読むだけにする。 */
    go?: (step: number) => void;
  } = $props();

  let list = $state<HTMLOListElement>();

  $effect(() => {
    const index = step;
    const labels = moves;
    const scroller = list?.parentElement;
    if (!scroller || !list || !labels[index]) return;
    const row = list.children[index];
    if (!row) return;
    function center() {
      if (!scroller?.clientHeight) return;
      const frame = scroller.getBoundingClientRect();
      const item = row!.getBoundingClientRect();
      scroller.scrollTop +=
        item.top - frame.top - scroller.clientTop + (item.height - scroller.clientHeight) / 2;
    }
    center();
    return observeResize(scroller, center);
  });
</script>

<ol bind:this={list}>
  {#each moves as { mark, markLabel, text, move, note }, index (index)}
    {@const separator = mark && !move ? " " : ""}
    {@const label = markLabel
      ? `${index} ${markLabel} ${text}${note ? ` ${note}` : ""}`
      : undefined}
    <li>
      {#snippet content()}
        <span class="number">{index}</span>
        <span class="move">{mark}{separator}{text}</span>
        {#if note}<span class="note">{note}</span>{/if}
      {/snippet}
      {#if go}
        <button
          type="button"
          class="entry"
          aria-current={index === step ? "step" : undefined}
          aria-label={label}
          onclick={() => go(index)}
        >
          {@render content()}
        </button>
      {:else}
        <div class="entry" aria-current={index === step ? "step" : undefined}>
          {@render content()}
        </div>
      {/if}
    </li>
  {/each}
</ol>

<style>
  ol {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .entry {
    display: grid;
    grid-template-columns: minmax(3ch, max-content) minmax(0, max-content) minmax(0, 1fr);
    align-items: center;
    gap: var(--s2);
    width: 100%;
    min-height: calc(var(--control-sm) + var(--s1));
    padding: var(--s1) var(--s2);
    border: 0;
    background: transparent;
    color: var(--c-text);
    font: inherit;
    font-size: var(--fs-label);
    text-align: left;
  }
  button {
    cursor: pointer;
  }
  .entry[aria-current="step"] {
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    box-shadow: inset calc(var(--s1) - var(--bw)) 0 0 var(--c-accent);
    font-weight: var(--fw-strong);
  }
  button:focus-visible {
    outline-offset: calc(-1 * var(--bw-strong));
  }
  .number,
  .note {
    color: var(--c-muted);
    font-size: var(--fs-small);
    text-align: right;
  }
  .number {
    font-variant-numeric: tabular-nums;
  }
  /* 着手の短い文字は 1 行に収まる。終局の文のような長い文字だけ、欄の幅で折り返す。 */
  .move,
  .note {
    overflow-wrap: anywhere;
  }
</style>
