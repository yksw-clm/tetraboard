<script lang="ts">
  import type { Snippet } from "svelte";
  import Crown from "./Crown.svelte";
  let {
    kind = "human",
    host = false,
    children,
  }: {
    kind?: "human" | "cpu" | "empty";
    host?: boolean;
    children?: Snippet;
  } = $props();
</script>

<span class="avatar" class:cpu={kind === "cpu"} class:empty={kind === "empty"}>
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {#if kind === "cpu"}
      <rect x="6" y="8" width="12" height="9" rx="2.5" fill="currentColor" />
      <circle class="eye" cx="9.6" cy="12.4" r="1.4" /><circle
        class="eye"
        cx="14.4"
        cy="12.4"
        r="1.4"
      />
      <path d="M12 8V5.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /><circle
        cx="12"
        cy="5"
        r="1.3"
        fill="currentColor"
      />
    {:else}
      <circle cx="12" cy="9.5" r="4.1" fill="currentColor" /><path
        d="M3.6 24v-2a8.4 6.2 0 0 1 16.8 0v2Z"
        fill="currentColor"
      />
    {/if}
  </svg>
  {#if host}<span class="crown"><Crown /></span>{/if}
  {@render children?.()}
</span>

<style>
  .avatar {
    position: relative;
    display: inline-grid;
    flex: none;
    width: var(--avatar-size);
    height: var(--avatar-size);
    color: var(--c-surface);
  }
  .crown {
    position: absolute;
    display: flex;
    inset: 0 auto auto 50%;
    transform: translate(-50%, -50%);
    pointer-events: none;
  }
  .avatar > svg {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    background: var(--c-avatar);
  }
  .cpu > svg {
    background: var(--c-cpu);
  }
  .empty > svg {
    background: var(--c-empty);
  }
  .eye {
    fill: var(--c-cpu);
  }
</style>
