<script lang="ts">
  import Avatar from "@tetraboard/ui/Avatar";
  import type { Account } from "#lib/auth.ts";
  let { state }: { state: Account["state"] } = $props();
</script>

<span class:empty={state === "none"}>
  <Avatar />
</span>

<style>
  span {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: var(--avatar-size);
    height: var(--avatar-size);
    border-radius: 50%;
    background: var(--c-avatar);
  }
  span :global(.avatar) {
    --avatar-size: var(--app-avatar-icon, var(--s6));
  }
  span :global(svg) {
    background: transparent;
    border-radius: 0;
  }
  .empty {
    border: var(--bw-strong) dashed var(--c-empty);
    background: var(--c-surface);
  }
  .empty :global(svg) {
    color: var(--c-empty);
  }
</style>
