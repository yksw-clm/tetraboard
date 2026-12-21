<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    pressed,
    onclick,
    children,
  }: {
    pressed: boolean;
    onclick: () => void;
    children: Snippet;
  } = $props();
</script>

<button type="button" aria-pressed={pressed} {onclick}>{@render children()}</button>

<style>
  button {
    flex: none;
    min-height: var(--choice-height, var(--control-sm));
    padding: var(--s1) var(--choice-padding, var(--s4));
    border: var(--bw-badge) solid var(--c-border);
    border-radius: var(--r-pill);
    background: var(--c-surface);
    color: inherit;
    font-weight: var(--fw-ui);
    font-size: var(--choice-font, var(--fs-note));
    cursor: pointer;
  }
  button[aria-pressed="true"] {
    border-color: var(--c-accent);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
</style>
