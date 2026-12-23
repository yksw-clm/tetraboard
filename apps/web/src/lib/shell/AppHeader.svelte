<script module lang="ts">
  import { lazy } from "#lib/sheet/lazy.ts";

  const appDrawer = lazy(() => import("./AppDrawer.svelte"));
</script>

<script lang="ts">
  import { onNavigate } from "$app/navigation";
  import { onMount } from "svelte";
  import { openedByKeyboard } from "@tetraboard/ui/keyboard";
  import Button from "@tetraboard/ui/Button";
  import type { PremiumMenu } from "#lib/premium/menu.ts";
  import type { Account } from "#lib/auth.ts";
  import AppLogo from "./AppLogo.svelte";
  import AppIcon from "./AppIcon.svelte";
  import AppNav from "./AppNav.svelte";
  import LazyMount from "#lib/sheet/LazyMount.svelte";
  import AccountMenu from "./AccountMenu.svelte";
  let {
    account,
    pathname,
    bell = { unread: false },
    premiumMenu,
    tournaments = false,
  }: {
    account: Account;
    tournaments?: boolean;
    premiumMenu?: PremiumMenu;
    pathname: string;
    bell?: { unread: boolean };
  } = $props();
  let drawer = $state(false);
  let keyboard = $state(false);
  let NotificationBell =
    $state<typeof import("#lib/notifications/NotificationBell.svelte").default>();

  onMount(() => {
    void import("#lib/notifications/NotificationBell.svelte")
      .then(({ default: Bell }) => {
        NotificationBell = Bell;
      })
      .catch(() => {});
  });

  onMount(appDrawer.preload);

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
  <div class="desktop"><AppNav {pathname} {tournaments} /></div>
  {#if NotificationBell}
    {#key account.state === "none" ? null : account.id}
      <NotificationBell {account} {bell} />
    {/key}
  {:else}
    <span class="bell-placeholder" aria-hidden="true">
      <AppIcon icon="bell" />
      {#if bell.unread}<span class="bell-dot"></span>{/if}
    </span>
  {/if}
  <AccountMenu {account} {premiumMenu} />
</header>
{#if drawer}
  <LazyMount load={appDrawer.load} failed={() => (drawer = false)}>
    {#snippet children({ default: AppDrawer })}
      <AppDrawer
        {account}
        {premiumMenu}
        {pathname}
        {tournaments}
        {keyboard}
        close={() => (drawer = false)}
      />
    {/snippet}
  </LazyMount>
{/if}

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
  .bell-placeholder {
    position: relative;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    margin-inline-start: auto;
  }
  .bell-dot {
    position: absolute;
    top: 8px;
    right: 9px;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--c-danger);
    box-shadow: 0 0 0 2px var(--c-surface);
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
