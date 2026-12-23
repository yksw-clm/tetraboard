<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type AppearanceSheet from "./AppearanceSheet.svelte";

  let props: ComponentProps<typeof AppearanceSheet> = $props();
</script>

{#await import("./AppearanceSheet.svelte") then { default: Sheet }}
  <Sheet {...props} />
{/await}
