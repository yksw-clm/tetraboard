<script lang="ts">
  import type { Snippet } from "svelte";
  let { children }: { children: Snippet } = $props();
</script>

<span class="badge">{@render children()}</span>

<style>
  .badge {
    --seat-badge-font: max(9px, calc(var(--seat-badge-size) * 0.5));
    position: absolute;
    z-index: 2;
    left: 50%;
    bottom: 0;
    transform: translate(-50%, 42%);
    display: grid;
    width: min(var(--seat-badge-size), calc(var(--avatar-size) * 0.55));
    height: min(var(--seat-badge-size), calc(var(--avatar-size) * 0.55));
    border-radius: 50%;
  }
</style>
