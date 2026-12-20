<script lang="ts">
  import type { Snippet } from "svelte";
  import { onMount } from "svelte";
  let {
    label,
    children,
    close,
    focusTarget,
    placement = "center",
  }: {
    label: string;
    children: Snippet;
    close: () => void;
    focusTarget?: string;
    placement?: "center" | "bottom";
  } = $props();
  let dialog: HTMLDialogElement;
  onMount(() => {
    dialog.showModal();
    // 開き方に応じて、最初の操作か、枠を付けない内容の箱に焦点を置く。
    if (focusTarget !== undefined) dialog.querySelector<HTMLElement>(focusTarget)?.focus();
  });
</script>

<dialog
  bind:this={dialog}
  aria-label={label}
  class:bottom={placement === "bottom"}
  oncancel={(event) => {
    event.preventDefault();
    close();
  }}
>
  {@render children()}
</dialog>

<style>
  dialog {
    color: var(--c-text);
    background: var(--c-surface);
    border: var(--bw) solid var(--c-border);
    box-shadow: var(--shadow-overlay);
    border-radius: var(--r-panel);
    width: min(calc(100% - var(--s4)), var(--dialog-width));
    padding: var(--s4);
  }
  dialog::backdrop {
    background: var(--c-scrim);
  }
  .bottom {
    width: min(100%, var(--dialog-width));
    max-width: 100%;
    margin: auto auto 0;
    padding: 18px var(--s4) var(--s6);
    border-radius: var(--r-panel) var(--r-panel) 0 0;
    box-shadow: var(--shadow-sheet);
  }
  @media (max-width: 1023px) {
    .bottom {
      width: 100%;
      border: 0;
    }
  }
</style>
