<script lang="ts">
  import { onImageError } from "@tetraboard/ui/Avatar";
  let { id, alt, size = 64 }: { id: string; alt: string; size?: number } = $props();

  let missing = $state<string>();
</script>

{#if missing === id}
  <span>画像は消えています</span>
{/if}
{#key id}
  {@const imageId = id}
  <img
    src={`/admin/images/avatars/${encodeURIComponent(imageId)}`}
    {alt}
    hidden={missing === id}
    width={size}
    height={size}
    {@attach onImageError(() => (missing = imageId))}
  />
{/key}

<style>
  img {
    border-radius: 50%;
  }
</style>
