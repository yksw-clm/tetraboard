<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import type { Account } from "#lib/auth.ts";
  import AppLogo from "./AppLogo.svelte";
  import AppIcon from "./AppIcon.svelte";
  import AppNav from "./AppNav.svelte";
  import AccountSummary from "./AccountSummary.svelte";
  import AccountLogout from "./AccountLogout.svelte";
  import LegalLinks from "./LegalLinks.svelte";
  let {
    account,
    pathname,
    keyboard = false,
    close,
  }: { account: Account; pathname: string; keyboard?: boolean; close: () => void } = $props();
</script>

<Dialog
  label="ナビゲーション"
  placement="left"
  focusTarget={keyboard ? ".heading button" : ".drawer"}
  {close}
>
  <div class="drawer" tabindex="-1">
    <div class="heading">
      <AppLogo select={close} />
      <Button variant="ghost" size="icon" aria-label="閉じる" onclick={close}>
        <AppIcon icon="close" />
      </Button>
    </div>
    <div class="summary"><AccountSummary {account} select={close} /></div>
    <div class="nav">
      <AppNav {pathname} select={close} />
    </div>
    {#if account.state === "member"}<div class="logout"><AccountLogout {close} /></div>{/if}
    <div class="legal"><LegalLinks variant="drawer" select={close} /></div>
  </div>
</Dialog>

<style>
  .drawer {
    display: flex;
    flex-direction: column;
    min-height: 100%;
  }
  .drawer:focus-visible {
    --focus-color: transparent;
  }
  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: var(--app-header-mobile);
    padding-inline: var(--s4) var(--s3);
    border-bottom: var(--bw) solid var(--c-border);
  }
  .summary {
    padding: var(--s4);
    border-bottom: var(--bw) solid var(--c-border);
    --avatar-size: var(--app-avatar-large);
    --app-avatar-icon: var(--app-avatar-large-icon);
  }
  .nav {
    padding: var(--s2);
    --app-icon-size: var(--seat-badge-size);
    --app-nav-height: var(--control-lg);
    --app-nav-gap: var(--s3);
  }
  .logout {
    border-top: var(--bw) solid var(--c-border);
    padding: var(--s3);
  }
  .legal {
    margin-top: auto;
    border-top: var(--bw) solid var(--c-border);
    padding: var(--s4);
  }
</style>
