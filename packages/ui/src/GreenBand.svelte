<script lang="ts">
  import type { Snippet } from "svelte";
  let { children, compact = false }: { children: Snippet; compact?: boolean } = $props();
</script>

<div class="band" class:compact><div class="body">{@render children()}</div></div>

<style>
  .band {
    background:
      radial-gradient(
          circle,
          var(--c-lobby-dots) var(--lobby-dot-radius),
          transparent var(--lobby-dot-edge)
        )
        0 0 / var(--lobby-dot-spacing) var(--lobby-dot-spacing),
      linear-gradient(160deg, var(--c-lobby-green), var(--c-lobby-green-dark));
    color: var(--c-surface);
    /* 緑の地の上では緑の枠が見えないので、フォーカスの枠を白にする（ADR 0065 の決定 2）。 */
    --focus-color: var(--c-surface);
    padding-block: var(--s5) var(--s6);
  }
  .compact {
    padding-block-end: var(--s5);
  }
  .body {
    padding-inline: var(--s4);
    max-width: var(--app-lobby-width);
    margin-inline: auto;
  }
</style>
