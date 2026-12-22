<script lang="ts">
  import Menu from "@tetraboard/ui/Menu";
  import type { PremiumMenu } from "#lib/premium/menu.ts";
  import type { Account } from "#lib/auth.ts";
  import AccountAvatar from "./AccountAvatar.svelte";
  import AccountSummary from "./AccountSummary.svelte";
  import AccountLogout from "./AccountLogout.svelte";
  let { account, premiumMenu }: { account: Account; premiumMenu?: PremiumMenu } = $props();
</script>

<div class="account">
  <Menu side="below" padding="panel">
    {#snippet trigger(attributes)}
      <button class="trigger" type="button" aria-label="アカウント" {...attributes}>
        <AccountAvatar {account} />
      </button>
    {/snippet}
    {#snippet children(close)}
      <div class="content">
        <AccountSummary {account} {premiumMenu} select={() => close()} />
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
    /* メニューはヘッダー（位置の基準）の右端の余白にそろえ、下端から少し重ねて出す。 */
    --menu-inset-end: var(--app-header-padding);
    --menu-offset: calc(-1 * var(--s1));
    --menu-width: min(var(--app-menu-width), calc(100vw - 2 * var(--app-header-padding)));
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
    --avatar-size: var(--app-avatar-size);
  }
  hr {
    margin: 0;
    border: 0;
    border-top: var(--bw) solid var(--c-border);
  }
</style>
