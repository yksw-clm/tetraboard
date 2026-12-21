<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    pressed,
    check = false,
    onclick,
    children,
  }: {
    pressed: boolean;
    check?: boolean;
    onclick: () => void;
    children: Snippet;
  } = $props();
</script>

<button type="button" aria-pressed={pressed} {onclick}>
  {#if check && pressed}<span aria-hidden="true">{"✓ "}</span>{/if}{@render children()}
</button>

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
    --chip-pressed: var(--c-surface-pressed);
    transition:
      background-color var(--dur-fast) var(--ease-enter),
      border-color var(--dur-fast) var(--ease-enter),
      color var(--dur-fast) var(--ease-enter),
      transform var(--dur-fast) var(--ease-enter);
  }
  @media (hover: hover) and (pointer: fine) {
    button[aria-pressed="false"]:hover {
      border-color: var(--c-muted);
    }
  }
  button[aria-pressed]:active {
    background: var(--chip-pressed);
    transform: scale(var(--press-scale));
  }
  button[aria-pressed="true"] {
    --chip-pressed: var(--c-accent-soft-pressed);
    border-color: var(--c-accent);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
</style>
