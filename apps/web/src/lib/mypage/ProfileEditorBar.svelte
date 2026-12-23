<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import type { Snippet } from "svelte";
  let {
    title,
    back,
    dismiss,
    busy,
    children,
  }: {
    title: string;
    back?: boolean;
    dismiss: () => void;
    busy: boolean;
    children: Snippet<[(event: PointerEvent) => void]>;
  } = $props();
  function holdInputFocus(event: PointerEvent) {
    // 押し終わるまで欄の説明を残し、シートの上端の位置を保つ。
    if (document.activeElement?.matches('input[type="text"]')) {
      event.preventDefault();
    }
  }
</script>

<header>
  <Button
    size="icon"
    variant="ghost"
    aria-label={back ? "戻る" : "閉じる"}
    disabled={busy}
    onpointerdown={holdInputFocus}
    onclick={dismiss}
  >
    {back ? "‹" : "×"}
  </Button>
  <h2 tabindex="-1">{title}</h2>
  {@render children(holdInputFocus)}
</header>

<style>
  header {
    position: sticky;
    top: calc(-1 * var(--dialog-padding-top));
    z-index: 2;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--s2);
    margin: calc(-1 * var(--dialog-padding-top)) calc(-1 * var(--s4)) 0;
    padding: var(--s2) var(--s3) var(--s2) var(--s2);
    background: var(--c-surface);
    border-bottom: var(--bw) solid var(--c-border);
  }
  /* 小さい見た目のまま、上下の余白も押せるようにする。 */
  header > :global(button) {
    position: relative;
  }
  header > :global(button)::after {
    content: "";
    position: absolute;
    inset: -6px -2px;
  }
  h2 {
    outline: none;
    margin: 0;
    font-size: var(--fs-body);
    font-weight: var(--fw-strong);
  }
</style>
