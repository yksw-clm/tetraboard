<script lang="ts">
  import { afterNavigate } from "$app/navigation";
  import Menu from "@tetraboard/ui/Menu";
  import Sheet from "@tetraboard/ui/Sheet";
  import type { Account } from "#lib/auth.ts";
  import AppIcon from "#lib/shell/AppIcon.svelte";
  import LazyBody from "#lib/sheet/LazyBody.svelte";
  import { lazy } from "#lib/sheet/lazy.ts";

  // 一覧の部品は開くまで使わないので、全ページの最初の JS に入れず、開くときに読む。
  const panel = lazy(() => import("./NotificationPanel.svelte").then((module) => module.default));

  let { account, bell }: { account: Account; bell: { unread: boolean } } = $props();
  let unread = $derived(bell.unread);
  const label = $derived(unread ? "通知（未読あり）" : "通知");
  let sheet = $state(false);
  let desktop = $state(false);
  let lastRead = Date.now();
  let version = 0;

  async function refreshUnread() {
    if (Date.now() - lastRead < 5 * 60 * 1000) return;
    lastRead = Date.now();
    const reading = ++version;
    const baseline = bell;
    try {
      const response = await fetch("/api/notifications/unread");
      if (!response.ok) return;
      const data: { unread: boolean } = await response.json();
      if (reading === version && baseline === bell) unread = data.unread;
    } catch {
      // 次に画面を移ったときか、タブに戻ったときに読み直す。
    }
  }

  function seen() {
    version++;
    lastRead = Date.now();
    unread = false;
  }

  afterNavigate(refreshUnread);
  // 開いたときに「読み込み中」を見せないよう、手すきのときに先に読んでおく。
  $effect(() => panel.preload());

  $effect(() => {
    const media = matchMedia("(min-width: 1024px)");
    function sync() {
      desktop = media.matches;
      if (desktop) sheet = false;
    }
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  });
</script>

<svelte:document
  onvisibilitychange={() => {
    if (document.visibilityState === "visible") void refreshUnread();
  }}
/>

{#snippet mark()}
  <AppIcon icon="bell" />
  {#if unread}<span class="dot"></span>{/if}
{/snippet}

<div class="bell">
  <div class="desktop">
    <Menu side="below" padding="panel" label="通知" disabled={!desktop}>
      {#snippet trigger(attributes)}
        <button class="trigger" type="button" aria-label={label} {...attributes}>
          {@render mark()}
        </button>
      {/snippet}
      {#snippet children(close)}
        <LazyBody load={panel.load} failure="通知を読み込めませんでした。">
          {#snippet children(NotificationPanel)}
            <NotificationPanel state={account.state} {seen} {close} />
          {/snippet}
        </LazyBody>
      {/snippet}
    </Menu>
  </div>
  <div class="mobile">
    <button
      class="trigger"
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={sheet}
      onclick={() => (sheet = true)}
    >
      {@render mark()}
    </button>
  </div>
</div>
{#if sheet}
  <Sheet label="通知" focusTarget=".sheet" close={() => (sheet = false)}>
    <div class="sheet" tabindex="-1">
      <LazyBody load={panel.load} failure="通知を読み込めませんでした。">
        {#snippet children(NotificationPanel)}
          <NotificationPanel state={account.state} {seen} close={() => (sheet = false)} />
        {/snippet}
      </LazyBody>
    </div>
  </Sheet>
{/if}

<style>
  .bell {
    margin-inline-start: auto;
    --menu-inset-end: var(--app-header-padding);
    --menu-offset: calc(-1 * var(--s1));
    --menu-width: min(380px, calc(100vw - 2 * var(--app-header-padding)));
    --notification-scroll: min(480px, calc(100vh - 200px));
  }
  .trigger {
    position: relative;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    padding: 0;
    color: var(--c-text);
    cursor: pointer;
  }
  .trigger:hover {
    background: var(--c-surface-hover);
  }
  .dot {
    position: absolute;
    top: 8px;
    right: 9px;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--c-danger);
    box-shadow: 0 0 0 2px var(--c-surface);
  }
  .desktop {
    display: none;
  }
  .sheet {
    outline: none;
    --notification-scroll: none;
  }
  @media (min-width: 1024px) {
    .desktop {
      display: block;
    }
    .mobile {
      display: none;
    }
  }
</style>
