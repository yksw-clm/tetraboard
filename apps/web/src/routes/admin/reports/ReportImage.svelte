<script lang="ts">
  import { onImageError } from "@tetraboard/ui/Avatar";
  import { avatarKind, type ImageKind } from "#lib/images/kinds.ts";
  let {
    kind = avatarKind,
    id,
    alt,
    size = 64,
  }: {
    kind?: ImageKind;
    id: string;
    alt: string;
    size?: number;
  } = $props();

  let missing = $state<string>();
</script>

{#if missing === id}
  <span>画像は消えています</span>
{/if}
{#key `${kind.name}:${id}`}
  {@const imageId = id}
  <img
    src={`/admin/images/${kind.prefix}/${encodeURIComponent(imageId)}`}
    {alt}
    hidden={missing === id}
    class:avatar={kind === avatarKind}
    width={(size * kind.size.width) / kind.size.height}
    height={size}
    {@attach onImageError(() => (missing = imageId))}
  />
{/key}

<style>
  .avatar {
    border-radius: 50%;
  }
</style>
