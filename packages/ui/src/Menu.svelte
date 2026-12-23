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
    side,
    padding = "list",
    label,
    disabled = false,
  }: {
    trigger: Snippet<[TriggerAttributes]>;
    children: Snippet<[(restoreFocus?: boolean) => void]>;
    /**
     * トリガーの下（`below`）か上（`above`）に、右端をそろえて開く。開閉の動きの起点も合わせる。
     * 位置の基準は、いちばん近い位置を持つ祖先。幅、右端からの距離、基準からの隙間は、呼ぶ側が
     * CSS で `--menu-width`、`--menu-inset-end`、`--menu-offset` を置いて決める（画面の幅で変えられる）。
     */
    side: "below" | "above";
    /** 枠の内側の余白。項目を並べるメニューは `list`（8px）、中身に見出しや区切りがあるものは `panel`（12px）。 */
    padding?: "list" | "panel";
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
    if (
      open &&
      event.key === "Escape" &&
      !event.defaultPrevented &&
      !document.querySelector(":modal")
    ) {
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
      class:below={side === "below"}
      class:above={side === "above"}
      class:panel={padding === "panel"}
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
    inset-inline-end: var(--menu-inset-end, 0px);
    width: var(--menu-width, auto);
    padding: var(--s2);
    background: var(--c-surface);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-overlay);
  }
  .panel {
    padding: var(--s3);
  }
  .below {
    top: calc(100% + var(--menu-offset, 0px));
    transform-origin: top right;
  }
  .above {
    bottom: calc(100% + var(--menu-offset, 0px));
    transform-origin: bottom right;
  }
</style>
