<script lang="ts">
  import type { Snippet } from "svelte";
  import { untrack } from "svelte";
  import { overlayMotion } from "./motion";
  let {
    label,
    children,
    close,
    focusTarget,
    modal = true,
    placement = "center",
  }: {
    label: string;
    children: Snippet;
    close: () => void;
    focusTarget?: string;
    /**
     * 偽なら非モーダル（`show()`）で開き、幕を自分で描く。非モーダルは焦点を閉じ込めないので、
     * 幕の下を `inert` にするのは呼ぶ側の役目。幕とダイアログの重なりの順は `--dialog-layer`、
     * 幕の上端は `--dialog-top`（上に押せる帯を残すとき）で、呼ぶ側が決める。
     */
    modal?: boolean;
    placement?: "center" | "bottom";
  } = $props();
  let dialog: HTMLDialogElement;
  let focused = false;
  // `modal` は開いたあとに変わっても、開き直して合わせる。
  $effect(() => {
    const wantModal = modal;
    if (dialog.open) dialog.close();
    if (wantModal) dialog.showModal();
    else dialog.show();
    // 開き方に応じて、最初の操作か、枠を付けない内容の箱に焦点を置く。焦点は最初の 1 回だけ動かす。
    const target = untrack(() => focusTarget);
    if (!focused && target !== undefined) dialog.querySelector<HTMLElement>(target)?.focus();
    focused = true;
  });
  function onkeydown(event: KeyboardEvent) {
    if (
      event.key === "Escape" &&
      !event.defaultPrevented &&
      dialog.open &&
      !dialog.inert &&
      !document.querySelector(":modal")
    ) {
      event.preventDefault();
      close();
    }
  }
</script>

<svelte:window onkeydown={modal ? undefined : onkeydown} />

{#if !modal}
  <div class="scrim" aria-hidden="true" transition:overlayMotion|global={{ motion: "fade" }}></div>
{/if}
<dialog
  bind:this={dialog}
  aria-label={label}
  class:nonmodal={!modal}
  class:bottom={placement === "bottom"}
  transition:overlayMotion|global={{
    motion: placement === "bottom" ? "bottom" : "scale",
    backdrop: true,
  }}
  oncancel={(event) => {
    event.preventDefault();
    if (!dialog.inert) close();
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
    opacity: var(--backdrop-opacity, 1);
  }
  .bottom {
    width: min(100%, var(--dialog-width));
    max-width: 100%;
    margin: auto auto 0;
    padding: 18px var(--s4) var(--s6);
    border-radius: var(--r-panel) var(--r-panel) 0 0;
    box-shadow: var(--shadow-sheet);
  }
  .scrim {
    position: fixed;
    z-index: var(--dialog-layer, 1);
    inset: var(--dialog-top, 0px) 0 0;
    background: var(--c-scrim);
  }
  .nonmodal {
    position: fixed;
    z-index: var(--dialog-layer, 1);
    inset: 0;
    max-height: calc(100% - var(--dialog-top, 0px));
  }
  .nonmodal.bottom {
    top: auto;
  }
  @media (max-width: 1023px) {
    .bottom {
      width: 100%;
      border: 0;
    }
  }
</style>
