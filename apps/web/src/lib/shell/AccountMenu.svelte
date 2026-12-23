<script module lang="ts">
  import { lazy } from "#lib/sheet/lazy.ts";

  const accountMenuContent = lazy(() => import("./AccountMenuContent.svelte"));
</script>

<script lang="ts">
  import Menu from "@tetraboard/ui/Menu";
  import type { PremiumMenu } from "#lib/premium/menu.ts";
  import type { Account } from "#lib/auth.ts";
  import AccountAvatar from "./AccountAvatar.svelte";
  import { onMount } from "svelte";
  let { account, premiumMenu }: { account: Account; premiumMenu?: PremiumMenu } = $props();
  let Content = $state.raw<Awaited<ReturnType<typeof accountMenuContent.load>>["default"]>();

  onMount(accountMenuContent.preload);

  async function openWhenLoaded(button: HTMLButtonElement) {
    try {
      const { default: component } = await accountMenuContent.load();
      // プリロード済みでも、元のクリックの処理が終わってから押し直す。
      setTimeout(() => {
        if (Content || !button.isConnected) return;
        Content = component;
        button.click();
      }, 0);
    } catch {
      // 次に押したときに読み直す。
    }
  }
</script>

<div class="account">
  <Menu side="below" padding="panel">
    {#snippet trigger(attributes)}
      <button
        class="trigger"
        type="button"
        aria-label="アカウント"
        {...attributes}
        onclick={(event) => {
          if (Content) attributes.onclick?.(event);
          else void openWhenLoaded(event.currentTarget);
        }}
      >
        <AccountAvatar {account} />
      </button>
    {/snippet}
    {#snippet children(close)}
      {#if Content}<Content {account} {premiumMenu} {close} />{/if}
    {/snippet}
  </Menu>
</div>

<style>
  .account {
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
</style>
