<script lang="ts" generics="T">
  import { onMount, type Snippet } from "svelte";

  let {
    load,
    failed,
    children,
  }: {
    load: () => Promise<T>;
    failed?: () => void;
    children: Snippet<[T]>;
  } = $props();
  let loaded = $state.raw<{ value: T }>();

  onMount(() => {
    let mounted = true;
    async function read() {
      try {
        const value = await load();
        if (mounted) loaded = { value };
      } catch {
        if (mounted) failed?.();
      }
    }
    void read();
    return () => {
      mounted = false;
    };
  });
</script>

{#if loaded}
  {@render children(loaded.value)}
{/if}
