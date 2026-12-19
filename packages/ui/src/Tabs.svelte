<script lang="ts">
  import type { Snippet } from "svelte";
  let {
    label,
    tabs,
    selected = $bindable(0),
  }: {
    label: string;
    tabs: readonly { label: string; panel: Snippet }[];
    selected?: number;
  } = $props();
  const id = $props.id();
  const buttons: HTMLButtonElement[] = $state([]);
  function move(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    selected = (selected + step + tabs.length) % tabs.length;
    buttons[selected]?.focus();
  }
</script>

<div class="tabs">
  <div class="list" role="tablist" aria-label={label} tabindex="-1" onkeydown={move}>
    {#each tabs as tab, index (index)}
      <button
        bind:this={buttons[index]}
        type="button"
        role="tab"
        id={`${id}-tab-${index}`}
        aria-controls={`${id}-panel-${index}`}
        aria-selected={index === selected}
        tabindex={index === selected ? 0 : -1}
        onclick={() => (selected = index)}
      >
        {tab.label}
      </button>
    {/each}
  </div>
  {#each tabs as tab, index (index)}
    <div
      class="panel"
      role="tabpanel"
      id={`${id}-panel-${index}`}
      aria-labelledby={`${id}-tab-${index}`}
      hidden={index !== selected}
    >
      {@render tab.panel()}
    </div>
  {/each}
</div>

<style>
  .tabs {
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
  }
  .list {
    display: flex;
    gap: var(--s1);
    padding: var(--s2) var(--s2) 0;
    border-bottom: var(--bw) solid var(--c-border);
  }
  button {
    flex: 1;
    height: var(--tab-height, 36px);
    border: 0;
    border-bottom: var(--bw-strong) solid transparent;
    background: transparent;
    color: var(--c-muted);
    font-size: var(--fs-label);
    font-weight: var(--fw-ui);
    cursor: pointer;
  }
  button[aria-selected="true"] {
    color: var(--c-text);
    border-bottom-color: var(--c-accent);
  }
  .panel {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
</style>
