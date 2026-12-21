<script lang="ts">
  import Menu from "@tetraboard/ui/Menu";
  import type { Account } from "#lib/auth.ts";
  import AccountAvatar from "./AccountAvatar.svelte";
  import AccountSummary from "./AccountSummary.svelte";
  import AccountLogout from "./AccountLogout.svelte";
  let { account }: { account: Account } = $props();
</script>

<div class="account">
  <Menu
    origin="top right"
    panelStyle="
    right: var(--app-header-padding);
    top: calc(100% - var(--s1));
    width: min(var(--app-menu-width), calc(100vw - 2 * var(--app-header-padding)));
  "
  >
    {#snippet trigger(attributes)}
      <button class="trigger" type="button" aria-label="アカウント" {...attributes}>
        <AccountAvatar {account} />
      </button>
    {/snippet}
    {#snippet children(close)}
      <div class="content">
        <AccountSummary {account} select={() => close()} />
        {#if account.state === "member"}
          <hr />
          <AccountLogout close={() => close(true)} />
        {/if}
      </div>
    {/snippet}
  </Menu>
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
  .content {
    display: grid;
    gap: var(--s3);
    padding: calc(var(--s3) - var(--s2));
    --avatar-size: var(--app-avatar-size);
  }
  hr {
    margin: 0;
    border: 0;
    border-top: var(--bw) solid var(--c-border);
  }
</style>
