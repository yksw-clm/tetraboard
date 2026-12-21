<script lang="ts">
  import { overlayMotion } from "@tetraboard/ui/motion";
  import type { Account } from "#lib/auth.ts";
  import AccountAvatar from "./AccountAvatar.svelte";
  import AccountSummary from "./AccountSummary.svelte";
  import AccountLogout from "./AccountLogout.svelte";
  let { account }: { account: Account } = $props();
  let open = $state(false);
  let root: HTMLDivElement;
  let trigger: HTMLButtonElement;
  const id = $props.id();

  function outside(event: PointerEvent) {
    if (open && event.target instanceof Node && !root.contains(event.target)) open = false;
  }
  function escape(event: KeyboardEvent) {
    if (open && event.key === "Escape") {
      open = false;
      trigger.focus();
    }
  }
</script>

<svelte:window onpointerdown={outside} onkeydown={escape} />
<div class="account" bind:this={root}>
  <button
    class="trigger"
    type="button"
    bind:this={trigger}
    aria-label="アカウント"
    aria-expanded={open}
    aria-controls={open ? id : undefined}
    onclick={() => (open = !open)}
  >
    <AccountAvatar {account} />
  </button>
  {#if open}
    <div class="menu" {id} transition:overlayMotion|global={{ motion: "scale", duration: "base" }}>
      <AccountSummary {account} select={() => (open = false)} />
      {#if account.state === "member"}
        <hr />
        <AccountLogout
          close={() => {
            open = false;
            trigger.focus();
          }}
        />
      {/if}
    </div>
  {/if}
</div>

<style>
  .account {
    margin-inline-start: auto;
  }
  .trigger {
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 50%;
    background: transparent;
    padding: 0;
    cursor: pointer;
    --avatar-size: var(--app-avatar-size);
  }
  .menu {
    transform-origin: top right;
    position: absolute;
    z-index: 1;
    right: var(--app-header-padding);
    top: calc(100% - var(--s1));
    display: grid;
    gap: var(--s3);
    width: min(var(--app-menu-width), calc(100vw - 2 * var(--app-header-padding)));
    padding: var(--s3);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-overlay);
    --avatar-size: var(--app-avatar-size);
  }
  hr {
    margin: 0;
    border: 0;
    border-top: var(--bw) solid var(--c-border);
  }
</style>
