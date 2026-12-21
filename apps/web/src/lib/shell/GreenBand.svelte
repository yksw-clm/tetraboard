<script lang="ts">
  import type { Snippet } from "svelte";
  let { children }: { children: Snippet } = $props();
</script>

<div class="band"><div class="body">{@render children()}</div></div>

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
    padding: var(--s5) var(--s4) var(--band-bottom, var(--s6));
  }
  .body {
    max-width: var(--app-lobby-width);
    margin-inline: auto;
  }
</style>
