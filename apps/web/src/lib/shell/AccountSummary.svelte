<script lang="ts">
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import FitText from "@tetraboard/ui/FitText";
  import type { PremiumMenu } from "#lib/premium/menu.ts";
  import { providerLabels, type Account } from "#lib/auth.ts";
  import PremiumBadge from "#lib/premium/PremiumBadge.svelte";
  import AccountAvatar from "./AccountAvatar.svelte";
  import ProviderLogo from "./ProviderLogo.svelte";
  let {
    account,
    select,
    premiumMenu,
  }: { account: Account; premiumMenu?: PremiumMenu; select?: () => void } = $props();
</script>

<div class="summary">
  <div class="who">
    <AccountAvatar {account} />
    {#if account.state === "none"}
      <p>ログインすると、ほかの端末でも記録を続けられます。</p>
    {:else}
      <div class="details">
        <FitText text={account.profile.name} />
        <PremiumNameSuffix premium={account.premium} />
        {#if account.state === "guest"}
          <small>ゲストで遊んでいます</small>
        {:else}
          {#each account.providers as provider (provider)}
            <small>
              <ProviderLogo {provider} />
              {providerLabels[provider]} でログイン中
            </small>
          {/each}
        {/if}
      </div>
    {/if}
  </div>
  {#if account.state !== "none"}
    <a class="personal" href="/account" onclick={select}>マイページ</a>
  {/if}
  <a class="personal" href="/settings" onclick={select}>設定</a>
  {#if account.state === "member" && premiumMenu}
    <a class="premium" href={premiumMenu === "offer" ? "/premium" : "/settings"} onclick={select}>
      <PremiumBadge --premium-badge-padding="1px var(--s2)" />
      {#if premiumMenu === "payment"}<span class="warn">支払いを確かめてください</span>
      {:else if premiumMenu === "member"}<span>入っています</span>
      {:else}<span>振り返りの道具を増やす</span>{/if}
    </a>
  {/if}
  {#if account.state !== "member"}
    <a href="/login" onclick={select}>
      {account.state === "guest" ? "ログインして記録を残す" : "ログイン"}
    </a>
  {/if}
</div>

<style>
  .summary {
    display: grid;
    gap: var(--s3);
  }
  .who {
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-width: 0;
  }
  .details {
    flex: 1;
    min-width: 0;
    font-size: var(--fs-body);
  }
  small {
    display: flex;
    align-items: center;
    gap: var(--s1);
    font-size: var(--fs-label);
    --provider-logo-size: var(--fs-label);
  }
  small,
  p {
    color: var(--c-muted);
  }
  p {
    font-size: var(--fs-note);
    margin: 0;
  }
  .personal {
    background: var(--c-surface);
    border: var(--bw) solid var(--c-border);
    color: var(--c-text);
  }
  a {
    display: grid;
    place-items: center;
    min-height: var(--control);
    padding-inline: var(--s3);
    border-radius: var(--r-button);
    background: var(--c-accent);
    color: var(--c-surface);
    font-weight: var(--fw-ui);
    text-decoration: none;
  }
  .premium {
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-height: var(--control-sm);
    padding-inline: var(--s1);
    background: transparent;
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .warn {
    color: var(--c-danger);
  }
</style>
