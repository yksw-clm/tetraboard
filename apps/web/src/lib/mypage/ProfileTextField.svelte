<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    id,
    label,
    counter,
    invalid = false,
    readonly = false,
    children,
  }: {
    id: string;
    label: string;
    counter?: string;
    invalid?: boolean;
    readonly?: boolean;
    children: Snippet;
  } = $props();
</script>

<div class="box" class:readonly>
  <div class="top">
    <label for={id}>{label}</label>
    {#if counter}<span class:invalid>{counter}</span>{/if}
  </div>
  <div class="value">{@render children()}</div>
</div>

<style>
  .box {
    display: grid;
    gap: 2px;
    padding: var(--s2) var(--s3);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    background: var(--c-surface);
  }
  .box:focus-within {
    border-color: var(--c-accent);
    box-shadow: 0 0 0 var(--bw) var(--c-accent);
  }
  .readonly {
    background: var(--c-row);
  }
  .top {
    display: flex;
    justify-content: space-between;
    font-size: var(--fs-small);
    color: var(--c-muted);
  }
  .invalid {
    color: var(--c-danger);
    font-weight: var(--fw-strong);
  }
  .value {
    display: flex;
    align-items: baseline;
    gap: var(--s1);
    color: var(--c-muted);
  }
  .value :global(input) {
    width: 100%;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--c-text);
    font: inherit;
    font-size: max(var(--input-font-size-min, 0px), var(--fs-body));
  }
</style>
