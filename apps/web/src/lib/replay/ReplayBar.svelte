<script lang="ts">
  import Button from "@tetraboard/ui/Button";

  let {
    step,
    last,
    go,
    showResult,
    listOpen = false,
    toggleList,
    listId,
    listButton = $bindable(),
    graphOpen = false,
    graphId,
    toggleGraph,
    graphButton = $bindable(),
  }: {
    step: number;
    last: number;
    go: (step: number) => void;
    listOpen?: boolean;
    toggleList?: (event: MouseEvent) => void;
    listId?: string;
    listButton?: HTMLButtonElement;
    graphOpen?: boolean;
    graphId?: string;
    toggleGraph?: (event: MouseEvent) => void;
    graphButton?: HTMLButtonElement;
    showResult?: (event: MouseEvent) => void;
  } = $props();

  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (
      event.target instanceof Element &&
      event.target.closest("input, textarea, select, [contenteditable], dialog, [role=dialog]")
    )
      return;
    const destination = {
      ArrowLeft: step - 1,
      ArrowRight: step + 1,
      Home: 0,
      End: last,
    };
    const next = destination[event.key as keyof typeof destination];
    if (typeof next !== "number") return;
    event.preventDefault();
    go(Math.max(0, Math.min(last, next)));
  }
</script>

<svelte:window onkeydown={keydown} />

<div class="status" data-replay-bar>
  <Button size="icon" aria-label="1 手戻る" disabled={step === 0} onclick={() => go(step - 1)}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6" /></svg>
  </Button>
  <input
    type="range"
    min="0"
    max={last}
    value={step}
    aria-label="手数"
    oninput={(event) => go(event.currentTarget.valueAsNumber)}
  />
  <Button size="icon" aria-label="1 手進む" disabled={step === last} onclick={() => go(step + 1)}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg>
  </Button>
  <span class="count"><b>{step}</b> / {last} 手</span>
  {#if toggleList}
    <button
      class="count count-button"
      type="button"
      bind:this={listButton}
      aria-label={`手の一覧（${step} / ${last} 手）`}
      aria-expanded={listOpen}
      aria-controls={listId}
      onclick={toggleList}
    >
      <span><b>{step}</b> / {last} 手</span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
  {/if}
  {#if toggleGraph}
    <button
      class="count-button graph-button"
      type="button"
      bind:this={graphButton}
      aria-expanded={graphOpen}
      aria-controls={graphId}
      onclick={toggleGraph}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 17 5-6 4 3 4-7 5 5" /></svg>
      形勢
    </button>
  {/if}
  {#if showResult}
    <Button size="small" onclick={showResult}>結果</Button>
  {/if}
</div>

<style>
  .status {
    display: flex;
    align-items: center;
    gap: var(--s2);
    padding: 0 var(--s2) 0 var(--s5);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
    --control: var(--control-sm);
  }
  input {
    flex: 1;
    min-width: 0;
    margin: 0;
    accent-color: var(--c-accent);
  }
  svg {
    width: var(--s5);
    height: var(--s5);
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .count {
    white-space: nowrap;
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .count-button {
    display: none;
    align-items: center;
    gap: var(--s1);
    height: var(--control-sm);
    padding-inline: var(--s2);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-chip);
    background: var(--c-surface);
    color: var(--c-text);
    font-family: inherit;
    cursor: pointer;
  }
  .count-button svg {
    width: var(--s3);
    height: var(--s3);
  }
  .count-button[aria-expanded="true"] {
    border-color: var(--c-accent);
    background: var(--c-accent-soft);
  }
  .count-button:not(.graph-button)[aria-expanded="true"] svg {
    transform: rotate(180deg);
  }
  @media (max-width: 1023px) {
    .status {
      border-radius: 0;
      padding-left: var(--s3);
    }
    span.count:has(+ .count-button) {
      display: none;
    }
    .count-button {
      display: inline-flex;
    }
  }
</style>
