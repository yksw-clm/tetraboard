<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import { overlayMotion } from "./motion";

  type TriggerAttributes = Pick<
    HTMLButtonAttributes,
    "onclick" | "aria-expanded" | "aria-controls"
  >;
  let {
    trigger,
    children,
    origin,
    panelStyle,
    label,
    disabled = false,
  }: {
    trigger: Snippet<[TriggerAttributes]>;
    children: Snippet<[(restoreFocus?: boolean) => void]>;
    origin: "top right" | "bottom right";
    panelStyle: string;
    label?: string;
    disabled?: boolean;
  } = $props();
  const id = $props.id();
  let open = $state(false);
  let root: HTMLDivElement;
  let triggerButton: HTMLButtonElement | undefined;

  $effect(() => {
    if (disabled) open = false;
  });

  function close(restoreFocus = false) {
    open = false;
    if (restoreFocus) triggerButton?.focus();
  }

  function outside(event: PointerEvent) {
    if (open && event.target instanceof Node && !root.contains(event.target)) close();
  }

  function escape(event: KeyboardEvent) {
    if (open && event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      close(true);
    }
  }

  const triggerAttributes = $derived<TriggerAttributes>({
    "aria-expanded": open && !disabled,
    "aria-controls": open && !disabled ? id : undefined,
    onclick: (event) => {
      triggerButton = event.currentTarget;
      if (!disabled) open = !open;
    },
  });
</script>

<svelte:window onpointerdown={outside} onkeydown={escape} />

<div bind:this={root}>
  {@render trigger(triggerAttributes)}
  {#if open && !disabled}
    <div
      class="menu"
      {id}
      role={label ? "group" : undefined}
      aria-label={label}
      style={panelStyle}
      style:transform-origin={origin}
      transition:overlayMotion|global={{ motion: "scale", duration: "base" }}
    >
      {@render children(close)}
    </div>
  {/if}
</div>

<style>
  .menu {
    position: absolute;
    z-index: 1;
    padding: var(--s2);
    background: var(--c-surface);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-overlay);
  }
</style>
