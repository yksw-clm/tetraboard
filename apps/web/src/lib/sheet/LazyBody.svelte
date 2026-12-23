<script lang="ts" generics="T">
  import Button from "@tetraboard/ui/Button";
  import { onMount, type Snippet } from "svelte";

  let {
    load,
    failure,
    children,
  }: {
    load: () => Promise<T>;
    failure: string;
    children: Snippet<[T]>;
  } = $props();
  let loaded = $state.raw<{ value: T }>();
  let failed = $state(false);

  async function read() {
    failed = false;
    try {
      loaded = { value: await load() };
    } catch {
      failed = true;
    }
  }

  onMount(() => void read());
</script>

{#if loaded}
  {@render children(loaded.value)}
{:else}
  <div class="placeholder" aria-busy={!failed}>
    {#if failed}
      <p role="alert">{failure}</p>
      <Button size="small" onclick={read}>もう一度読む</Button>
    {:else}
      <p>読み込み中</p>
    {/if}
  </div>
{/if}

<style>
  .placeholder {
    min-block-size: var(--lazy-body-min-block-size, calc(var(--s8) * 3));
  }
  .placeholder p {
    margin: 0 0 var(--s2);
  }
</style>
