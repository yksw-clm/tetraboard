<svelte:options namespace="svg" />

<script lang="ts">
  import type { StoneColor } from "./types";

  let { id }: { id: string } = $props();
  const colors: StoneColor[] = ["black", "white", "red", "blue"];
</script>

<defs>
  {#each colors as color (color)}
    <radialGradient id={`${id}-${color}`} cx="0.36" cy="0.3" r="0.78">
      <stop offset="0" style:stop-color={`var(--c-stone-${color}-hi, var(--c-stone-${color}))`} />
      <stop offset="0.55" style:stop-color={`var(--c-stone-${color})`} />
      <stop offset="1" style:stop-color={`var(--c-stone-${color}-lo, var(--c-stone-${color}))`} />
    </radialGradient>
  {/each}
</defs>
