<script lang="ts">
  import { isAccountChanged, useShownAccount } from "#lib/shown-account.ts";
  import { goto, invalidateAll } from "$app/navigation";
  import { page } from "$app/state";
  import { isProviderId, providerLabels, type ProviderId } from "#lib/auth.ts";
  import { useSuspensionNotice } from "#lib/suspension/context.ts";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import Button from "@tetraboard/ui/Button";
  import PremiumBadge from "#lib/premium/PremiumBadge.svelte";
  import PremiumManage from "#lib/premium/PremiumManage.svelte";
  import LoginMethods, { type LoginMethodMessage } from "#lib/settings/LoginMethods.svelte";
  import SessionDevices from "#lib/settings/SessionDevices.svelte";
  import { expiredLoginMessage as expired } from "#lib/settings/devices.ts";
  import AccountLogout from "#lib/shell/AccountLogout.svelte";
  import LoginButtons from "#lib/shell/LoginButtons.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import type { PageProps } from "./$types";

  const shownAccount = useShownAccount();
  let { data, form }: PageProps = $props();
  const account = $derived(data.account);
  const notice = useSuspensionNotice();
  let confirming = $state<ProviderId | null>(null);
  let busy = $state(false);
  let messages = $state<Partial<Record<ProviderId, LoginMethodMessage>>>({});
  const remaining = $derived(
    account.state === "member"
      ? account.providers
          .filter((id) => id !== confirming)
          .map((id) => providerLabels[id])
          .join(" または ")
      : "",
  );
  const rateLimited = "短い間に操作が続きました。1 分ほど待ってからお試しください。";
  const lastMethod = "最後のログイン方法は外せません。";
  function loginMethodSuccess(text: string): LoginMethodMessage {
    return {
      text: text + "ほかの端末のログインはそのままです。",
      tone: "ok",
      link: { href: "#devices", text: "ログインしている端末" },
    };
  }

  $effect(() => {
    // 浅い置き換えでは page.url は変わらないので、置き換えたあとの URL を読む。
    const current = page.shallow?.url ?? page.url;
    const url = new URL(current.href);
    const result = url.searchParams.get("link");
    const provider = url.searchParams.get("provider");
    if (!result || !isProviderId(provider)) return;
    const label = providerLabels[provider];
    const texts = new Map([
      ["linked", `${label} をつなぎました。`],
      ["in_use", `この ${label} は、別のアカウントで使われています。`],
      ["duplicate", `このアカウントには、すでに別の ${label} がつながっています。`],
      ["cancelled", `${label} とつなぐのをやめました。`],
      ["expired", expired],
      ["rate_limited", rateLimited],
      ["failed", `${label} とつなげませんでした。もう一度お試しください。`],
    ]);
    const text = texts.get(result);
    if (!text) return;
    // 「つなぎました」は、その方法が今のアカウントに本当につながっているときだけ出す。
    const connected = account.state === "member" && account.providers.includes(provider);
    if (result !== "linked" || connected) {
      messages[provider] = result === "linked" ? loginMethodSuccess(text) : { text, tone: "error" };
    }
    url.searchParams.delete("link");
    url.searchParams.delete("provider");
    void goto(url, { state: page.state, shallow: true, replace: true });
  });

  async function unlink(provider: ProviderId) {
    if (busy) return;
    busy = true;
    delete messages[provider];
    const label = providerLabels[provider];
    const failure = `${label} を外せませんでした。もう一度お試しください。`;
    try {
      const headers = shownAccount.headers();
      const response = await fetch(`/api/account/login-methods/${provider}`, {
        method: "DELETE",
        ...(Object.keys(headers).length ? { headers } : {}),
      });
      confirming = null;
      if (await isAccountChanged(response)) {
        messages[provider] = { text: await shownAccount.changed(), tone: "error" };
        return;
      }
      if (response.status === 204) {
        messages[provider] = loginMethodSuccess(`${label} を外しました。`);
        await invalidateAll();
        return;
      }
      const body = (await response.json()) as { error?: { code?: string } };
      const code = body.error?.code;
      if (response.status === 403 && code === "account_suspended") {
        notice?.rejected("いまはログイン方法を外せません");
        return;
      }
      const texts = new Map([
        ["rate_limited", rateLimited],
        ["last_method", lastMethod],
        ["unauthorized", expired],
        ["login_required", expired],
      ]);
      messages[provider] = { text: texts.get(code ?? "") ?? failure, tone: "error" };
      if (response.status === 409 || response.status === 404) await invalidateAll();
    } catch {
      confirming = null;
      messages[provider] ??= { text: failure, tone: "error" };
    } finally {
      busy = false;
    }
  }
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
  <LoginMethods linked={account.providers} {messages}>
    {#snippet action({ provider, linked, last })}
      {#if linked}
        <Button size="small" disabled={last || busy} onclick={() => (confirming = provider)}>
          外す
        </Button>
      {:else if data.availableProviders.includes(provider)}
        <form method="POST" action={`/api/account/login-methods/${provider}`}>
          <Button size="small" type="submit">つなぐ</Button>
        </form>
      {/if}
    {/snippet}
  </LoginMethods>

  {#if confirming}
    {@const provider = confirming}
    {@const label = providerLabels[provider]}
    <Sheet
      label={`${label} を外しますか`}
      focusTarget=".cancel"
      close={() => (confirming = null)}
      {busy}
    >
      <div class="confirmation">
        <h3>{label} を外しますか</h3>
        <p>外すと、{label} ではこのアカウントにログインできなくなります。</p>
        <p>
          そのあと {label} でログインすると、新しい別のアカウントができます。今の記録は引き継ぎません。
        </p>
        <p>このアカウントには、{remaining} でログインできます。</p>
        <SheetActions>
          <Button variant="danger" onclick={() => unlink(provider)} disabled={busy}>外す</Button>
          <Button class="cancel" onclick={() => (confirming = null)} disabled={busy}>やめる</Button>
        </SheetActions>
      </div>
    </Sheet>
  {/if}

  <SessionDevices devices={data.devices} deviceTotal={data.deviceTotal} now={data.deviceNow} />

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
  .confirmation {
    display: grid;
    gap: var(--s3);
  }
  .confirmation h3,
  .confirmation p {
    margin: 0;
  }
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
