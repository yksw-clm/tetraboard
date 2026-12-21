<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  let {
    children,
    variant = "default",
    size = "default",
    ...attributes
  }: HTMLButtonAttributes & {
    children?: Snippet;
    variant?: "default" | "primary" | "danger" | "ghost";
    size?: "default" | "small" | "large" | "icon";
  } = $props();
</script>

<button
  type="button"
  class:primary={variant === "primary"}
  class:danger={variant === "danger"}
  class:ghost={variant === "ghost"}
  class:small={size === "small"}
  class:large={size === "large"}
  class:icon={size === "icon"}
  {...attributes}
>
  {@render children?.()}
</button>

<style>
  button {
    height: var(--control);
    padding-inline: var(--s4);
    border: var(--bw) solid var(--c-border);
    background: var(--c-surface);
    border-radius: var(--r-button);
    font-weight: var(--fw-ui);
    white-space: nowrap;
    cursor: pointer;
    --button-hover: var(--c-surface-hover);
    --button-pressed: var(--c-surface-pressed);
    transition:
      background-color var(--dur-fast) var(--ease-enter),
      border-color var(--dur-fast) var(--ease-enter),
      transform var(--dur-fast) var(--ease-enter);
  }
  @media (hover: hover) and (pointer: fine) {
    button:enabled:hover {
      background: var(--button-hover);
    }
    .primary:enabled:hover {
      border-color: var(--button-hover);
    }
  }
  button:enabled:active {
    background: var(--button-pressed);
    transform: scale(var(--press-scale));
  }
  .primary:enabled:active {
    border-color: var(--button-pressed);
  }
  .primary {
    --button-hover: var(--c-accent-hover);
    --button-pressed: var(--c-accent-hover);
    background: var(--c-accent);
    border-color: var(--c-accent);
    color: var(--c-surface);
  }
  .danger {
    --button-hover: var(--c-danger-hover);
    color: var(--c-danger);
    border-color: var(--c-danger-border);
  }
  .ghost {
    background: transparent;
    border-color: transparent;
  }
  .small {
    height: var(--control-sm);
    padding-inline: var(--s3);
    font-size: var(--fs-label);
  }
  .large {
    height: var(--control-lg);
  }
  .icon {
    display: inline-grid;
    width: var(--control);
    flex: none;
    place-items: center;
    padding: 0;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
</style>
