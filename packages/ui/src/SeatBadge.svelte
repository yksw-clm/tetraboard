<script lang="ts">
  import type { Snippet } from "svelte";
  let { children }: { children: Snippet } = $props();
</script>

<span class="badge">{@render children()}</span>

<style>
  .badge {
    --seat-badge-font: max(9px, calc(var(--seat-badge-size) * 0.5));
    position: absolute;
    right: 0;
    bottom: 0;
    transform: translate(22%, 18%);
    display: grid;
    width: var(--seat-badge-size);
    height: var(--seat-badge-size);
    border-radius: 50%;
  }
</style>
