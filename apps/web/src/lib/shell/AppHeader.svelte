<script lang="ts">
  import { onNavigate } from "$app/navigation";
  import { openedByKeyboard } from "@tetraboard/ui/keyboard";
  import Button from "@tetraboard/ui/Button";
  import type { PremiumMenu } from "#lib/premium/menu.ts";
  import type { Account } from "#lib/auth.ts";
  import AppLogo from "./AppLogo.svelte";
  import AppIcon from "./AppIcon.svelte";
  import AppNav from "./AppNav.svelte";
  import AppDrawer from "./AppDrawer.svelte";
  import AccountMenu from "./AccountMenu.svelte";
  let {
    account,
    pathname,
    premiumMenu,
  }: { account: Account; premiumMenu?: PremiumMenu; pathname: string } = $props();
  let drawer = $state(false);
  let keyboard = $state(false);

  onNavigate(() => {
    drawer = false;
  });

  $effect(() => {
    const desktop = matchMedia("(min-width: 1024px)");
    function closeOnDesktop() {
      if (desktop.matches) drawer = false;
    }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  });
</script>

<svelte:window onpopstate={() => (drawer = false)} />

<header>
  <div class="toggle">
    <Button
      variant="ghost"
      size="icon"
      aria-label="ナビゲーションを開く"
      aria-expanded={drawer}
      onclick={(event: MouseEvent) => {
        keyboard = openedByKeyboard(event);
        drawer = true;
      }}
    >
      <AppIcon icon="menu" />
    </Button>
  </div>
  <AppLogo />
  <div class="desktop"><AppNav {pathname} /></div>
  <AccountMenu {account} {premiumMenu} />
</header>
{#if drawer}<AppDrawer
    {account}
    {premiumMenu}
    {pathname}
    {keyboard}
    close={() => (drawer = false)}
  />{/if}

<style>
  header {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: var(--s2);
    height: var(--app-header-mobile);
    --app-header-padding: var(--s3);
    padding-inline: var(--app-header-padding);
    background: var(--c-surface);
    border-bottom: var(--bw) solid var(--c-border);
  }
  .desktop {
    display: none;
  }
  @media (min-width: 1024px) {
    header {
      height: var(--app-header-desktop);
      gap: var(--s4);
      --app-header-padding: var(--s6);
    }
    .desktop {
      display: block;
      --app-icon-size: var(--s5);
      --app-nav-flow: column;
    }
    .toggle {
      display: none;
    }
  }
</style>
