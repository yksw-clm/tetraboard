<script lang="ts">
  import { boardBodyParts } from "./text";
  let { body, origin }: { body: string; origin: string } = $props();
  const parts = $derived(boardBodyParts(body, origin));
</script>

<p>
  {#each parts as part, index (index)}{#if part.type === "link"}<a href={part.href}>
        {part.text}
      </a>{:else}{part.text}{/if}{/each}
</p>

<style>
  p {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  a {
    color: var(--c-accent-text);
  }
</style>
