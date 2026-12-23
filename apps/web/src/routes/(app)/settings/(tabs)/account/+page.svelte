<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import PremiumBadge from "#lib/premium/PremiumBadge.svelte";
  import PremiumManage from "#lib/premium/PremiumManage.svelte";
  import LoginMethods from "#lib/settings/LoginMethods.svelte";
  import AccountLogout from "#lib/shell/AccountLogout.svelte";
  import LoginButtons from "#lib/shell/LoginButtons.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  const account = $derived(data.account);
</script>

<PageMeta title="アカウントの設定 | TetraBoard" noindex />

{#snippet deletionRow()}
  <div class="row">
    <span>退会</span>
    <Button variant="danger" size="small" href="/settings/account-deletion">退会の手続きへ</Button>
  </div>
{/snippet}

<h2>ログイン方法</h2>
{#if account.state === "member"}
  <LoginMethods linked={account.providers} />

  {#if data.premiumSummary || data.offered}
    <h2>Premium</h2>
    {#if data.premiumSummary}
      <PremiumManage
        summary={data.premiumSummary}
        offered={data.offered}
        portalAvailable={data.portalAvailable}
        suspended={data.suspended}
        portalError={form?.portalError}
      />
    {:else}
      <div class="card row">
        <span class="offer"><PremiumBadge /> 振り返りの道具を増やす</span>
        <Button size="small" href="/premium">くわしく</Button>
      </div>
    {/if}
  {/if}

  <h2>ログアウトと退会</h2>
  <div class="card rows">
    <div class="row">
      <span>このブラウザからログアウト</span>
      <AccountLogout variant="default" size="small" close={() => {}} />
    </div>
    {@render deletionRow()}
  </div>
{:else}
  <div class="card">
    <strong class="guest-title">
      {account.state === "guest" ? "ゲストで遊んでいます" : "ログインしていません"}
    </strong>
    <p class="lead">
      ログインすると、ほかの端末やブラウザでも同じ記録で遊べます。{account.state === "guest"
        ? "ゲストで遊んだ記録は引き継げます。"
        : ""}
    </p>
    <div class="login">
      <LoginButtons providers={data.availableProviders} returnTo="/settings/account" />
    </div>
  </div>
  {#if data.offered}
    <p class="hint">Premium は、ログインすると申し込めます。</p>
  {/if}
  {#if account.state === "guest"}
    <div class="card rows guest-rows">
      {@render deletionRow()}
    </div>
  {/if}
{/if}

<style>
  h2 {
    margin: var(--s5) 0 var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  h2:first-of-type {
    margin-top: 0;
  }
  .card {
    padding: var(--s4);
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
  }
  .rows {
    padding-block: var(--s1);
  }
  .row {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
    column-gap: var(--s3);
    font-size: var(--fs-note);
  }
  .rows .row {
    min-height: var(--control-lg);
    padding-block: var(--s1);
  }
  .row + .row {
    border-top: var(--bw) solid var(--c-border);
  }
  .offer {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  .guest-title {
    display: block;
    margin-bottom: var(--s2);
    font-size: var(--fs-body);
  }
  .lead {
    margin: 0 0 var(--s3);
    font-size: var(--fs-note);
  }
  .login :global(p) {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .hint {
    margin: var(--s3) 0 0;
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .guest-rows {
    margin-top: var(--s4);
  }
</style>
