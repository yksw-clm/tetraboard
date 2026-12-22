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
    placement?: "center" | "bottom" | "left";
  } = $props();
  let dialog: HTMLDialogElement;
  let focused = false;
  let initialFocus: HTMLElement | undefined;
  // 閉じる動きの途中か。呼ぶ側が外したあとも、動きが終わるまで要素は残る（ADR 0065 の決定 3）。
  // その間は Esc や二度目の `close` を受けず、非モーダルの幕と本体は押下を後ろへ通す。
  // 閉じる途中で呼ぶ側が戻したときは、開く動きに戻り、焦点を最初の置き場所へ戻す。
  let closing = $state(false);
  function reopen() {
    if (!closing) return;
    closing = false;
    initialFocus?.focus({ preventScroll: true });
    dialog.scrollTop = 0;
  }
  // `modal` は開いたあとに変わっても、開き直して合わせる。
  $effect(() => {
    const wantModal = modal;
    if (dialog.open) dialog.close();
    if (wantModal) dialog.showModal();
    else dialog.show();
    // 開き方に応じて、最初の操作か、枠を付けない内容の箱に焦点を置く。焦点は最初の 1 回だけ動かす。
    const target = untrack(() => focusTarget);
    if (!focused) {
      if (target !== undefined)
        dialog.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
      dialog.scrollTop = 0;
    }
    if (document.activeElement instanceof HTMLElement && dialog.contains(document.activeElement)) {
      initialFocus = document.activeElement;
    }
    focused = true;
  });
  function onbackdrop(event: MouseEvent) {
    if (placement !== "left" || closing || event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    // 幕のクリックは dialog に届くので、本体の外側か座標で確かめる。
    if (
      event.clientX < left ||
      event.clientX >= right ||
      event.clientY < top ||
      event.clientY >= bottom
    ) {
      close();
    }
  }
  function onkeydown(event: KeyboardEvent) {
    if (
      event.key === "Escape" &&
      !event.defaultPrevented &&
      dialog.open &&
      !closing &&
      !document.querySelector(":modal")
    ) {
      event.preventDefault();
      close();
    }
  }
</script>

<svelte:window onkeydown={modal ? undefined : onkeydown} />

{#if !modal}
  <div
    class="scrim"
    class:closing
    aria-hidden="true"
    transition:overlayMotion|global={{ motion: "fade" }}
  ></div>
{/if}
<dialog
  bind:this={dialog}
  aria-label={label}
  class:nonmodal={!modal}
  class:bottom={placement === "bottom"}
  class:left={placement === "left"}
  onclick={placement === "left" ? onbackdrop : undefined}
  class:closing
  onintrostart={reopen}
  onoutrostart={() => (closing = true)}
  onoutroend={() => {
    // DOM から外す前に閉じて、ブラウザが開く前の要素へ焦点を戻せるようにする。
    if (modal && closing) dialog.close();
  }}
  transition:overlayMotion|global={{
    motion: placement === "center" ? "scale" : placement,
    backdrop: true,
  }}
  oncancel={(event) => {
    event.preventDefault();
    if (!closing) close();
  }}
>
  {@render children()}
</dialog>

<style>
  dialog {
    color: var(--c-text);
    background: var(--c-surface);
    /* 本体はいつも白い地なので、置き場所（緑の帯の中など）の枠の色を受け継がない（ADR 0065 の決定 2）。 */
    --focus-color: var(--c-accent);
    border: var(--bw) solid var(--c-border);
    box-shadow: var(--shadow-overlay);
    border-radius: var(--r-panel);
    width: min(calc(100% - var(--s4)), var(--dialog-width));
    --dialog-padding-top: var(--s4);
    --dialog-padding-bottom: var(--s4);
    padding: var(--dialog-padding-top) var(--s4) var(--dialog-padding-bottom);
    /* WebKit が焦点を置いたフォームを後から上端に寄せても、余白を残す。 */
    scroll-padding-top: var(--dialog-padding-top);
  }
  dialog:has(:global([data-sheet-actions])) {
    overflow: auto;
    padding-bottom: 0;
  }
  dialog::backdrop {
    background: var(--c-scrim);
    opacity: var(--backdrop-opacity, 1);
  }
  .bottom {
    width: min(100%, var(--dialog-width));
    max-width: 100%;
    margin: auto auto 0;
    --dialog-padding-top: 18px;
    --dialog-padding-bottom: var(--s6);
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
  .nonmodal:not(.bottom, .left) {
    margin: auto;
  }
  .nonmodal.bottom {
    top: auto;
  }
  .left {
    position: fixed;
    inset: 0 auto 0 0;
    margin: 0;
    height: 100%;
    max-height: 100%;
    width: min(85vw, var(--app-drawer-width));
    max-width: 100%;
    --dialog-padding-top: 0px;
    padding: 0;
    border: 0;
    border-radius: 0;
  }
  /* 非モーダルは閉じる途中から後ろ（盤など）を押せるようにする。モーダルは最前面のあいだ後ろが
     操作を受けないので、閉じる動きの間（約 200ms）は待つ（ADR 0065 の決定 3）。 */
  .scrim.closing,
  .nonmodal.closing {
    pointer-events: none;
  }
  @media (max-width: 1023px) {
    .bottom {
      width: 100%;
      border: 0;
    }
  }
</style>
