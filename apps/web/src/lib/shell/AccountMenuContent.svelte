<script lang="ts">
  import type { PremiumMenu } from "#lib/premium/menu.ts";
  import type { Account } from "#lib/auth.ts";
  import AccountSummary from "./AccountSummary.svelte";
  import AccountLogout from "./AccountLogout.svelte";

  let {
    account,
    premiumMenu,
    close,
  }: {
    account: Account;
    premiumMenu?: PremiumMenu;
    close: (restoreFocus?: boolean) => void;
  } = $props();
</script>

<div class="content">
  <AccountSummary {account} {premiumMenu} select={() => close()} />
  {#if account.state === "member"}
    <hr />
    <AccountLogout close={() => close(true)} />
  {/if}
</div>

<style>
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
