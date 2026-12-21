<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { overlayMotion } from "@tetraboard/ui/motion";
  import { onMount } from "svelte";
  import type { Account } from "#lib/auth.ts";
  import AppLogo from "./AppLogo.svelte";
  import AppIcon from "./AppIcon.svelte";
  import AppNav from "./AppNav.svelte";
  import AccountSummary from "./AccountSummary.svelte";
  import AccountLogout from "./AccountLogout.svelte";
  let {
    account,
    pathname,
    keyboard = false,
    close,
  }: { account: Account; pathname: string; keyboard?: boolean; close: () => void } = $props();
  let dialog: HTMLDialogElement;
  // 閉じる動きの途中か（Dialog と同じ。ADR 0065 の決定 3）。
  let closing = $state(false);

  onMount(() => {
    dialog.showModal();
    // 最初の要素（ロゴ）には焦点を置かない。キーボードで開いたときは閉じるボタンに置き、
    // タップやクリックで開いたときは枠を出さないよう、ドロワーそのものに置く。
    // WebKit は、スクリプトで移した焦点にも :focus-visible の枠を出すため。
    const target = keyboard
      ? dialog.querySelector<HTMLButtonElement>(".heading button")
      : dialog.querySelector<HTMLElement>(".drawer");
    target?.focus();
    return () => dialog.close();
  });
</script>

<dialog
  bind:this={dialog}
  aria-label="ナビゲーション"
  onintrostart={() => {
    // 閉じる途中で開き直したときは、焦点をドロワーへ戻す。
    if (closing) dialog.querySelector<HTMLElement>(".drawer")?.focus();
    closing = false;
  }}
  onoutrostart={() => (closing = true)}
  transition:overlayMotion|global={{ motion: "left", backdrop: true }}
  oncancel={(event) => {
    event.preventDefault();
    if (!closing) close();
  }}
  onclick={(event) => {
    if (event.target === dialog && !closing) close();
  }}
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
  </div>
</dialog>

<style>
  dialog {
    position: fixed;
    inset: 0 auto 0 0;
    margin: 0;
    height: 100%;
    max-height: 100%;
    width: min(85vw, var(--app-drawer-width));
    max-width: 100%;
    padding: 0;
    border: 0;
    background: var(--c-surface);
    color: var(--c-text);
    box-shadow: var(--shadow-overlay);
  }
  dialog::backdrop {
    background: var(--c-scrim);
    opacity: var(--backdrop-opacity, 1);
  }
  .drawer {
    min-height: 100%;
  }
  .drawer:focus {
    outline: none;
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
</style>
