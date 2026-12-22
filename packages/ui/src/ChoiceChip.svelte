<script lang="ts">
  import type { Snippet } from "svelte";

  let props: {
    pressed: boolean;
    check?: boolean;
    children: Snippet;
  } & ({ href: string; onclick?: never } | { href?: never; onclick: () => void }) = $props();
</script>

{#snippet label()}
  {#if props.check && props.pressed}<span aria-hidden="true">
      {"✓ "}
    </span>{/if}{@render props.children()}
{/snippet}

{#if props.href !== undefined}
  <a
    class="chip"
    class:pressed={props.pressed}
    href={props.href}
    aria-current={props.pressed ? "page" : undefined}
  >
    {@render label()}
  </a>
{:else}
  <button
    class="chip"
    class:pressed={props.pressed}
    type="button"
    aria-pressed={props.pressed}
    onclick={props.onclick}
  >
    {@render label()}
  </button>
{/if}

<style>
  .chip {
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
  a.chip {
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    text-decoration: none;
  }
  @media (hover: hover) and (pointer: fine) {
    .chip:not(.pressed):hover {
      border-color: var(--c-muted);
    }
  }
  .chip:active {
    background: var(--chip-pressed);
    transform: scale(var(--press-scale));
  }
  .pressed {
    --chip-pressed: var(--c-accent-soft-pressed);
    border-color: var(--c-accent);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
</style>
