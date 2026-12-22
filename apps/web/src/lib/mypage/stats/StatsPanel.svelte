<script lang="ts">
  import type { Snippet } from "svelte";
  let { title, note, children }: { title: string; note?: string; children: Snippet } = $props();
</script>

<section>
  <h2>{title}</h2>
  {@render children()}
  {#if note}<p>{note}</p>{/if}
</section>

<style>
  section {
    min-width: 0;
    padding: var(--s4);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  h2 {
    margin: 0 0 var(--s3);
    font-size: var(--fs-lobby-game);
  }
  p {
    margin: var(--s3) 0 0;
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
</style>
