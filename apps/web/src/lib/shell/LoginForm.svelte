<script lang="ts">
  import { providerLabels, type ProviderId } from "#lib/auth.ts";
  import LoginButtons from "./LoginButtons.svelte";
  let {
    providers,
    error,
    returnTo,
    provider = null,
  }: {
    providers: ProviderId[];
    error: string | null;
    returnTo: string;
    provider?: ProviderId | null;
  } = $props();
  const messages = new Map([
    ["cancelled", "ログインをキャンセルしました。"],
    ["expired", "ログインの途中で時間が切れました。もう一度お試しください。"],
    ["rate_limited", "短い間にログインが続きました。1 分ほど待ってからお試しください。"],
    ["signed_in", "ほかのアカウントでログインしています。ログアウトしてからお試しください。"],
  ]);
  const label = $derived(provider ? providerLabels[provider] : null);
  const providerMessages = $derived(
    new Map([
      ["cancelled", `${label} でのログインをやめました。`],
      ["expired", `${label} でのログインの途中で時間が切れました。もう一度お試しください。`],
      [
        "signed_in",
        `この ${label} は、まだどのアカウントにもつながっていません。今のアカウントに足すときは、設定のアカウントからつないでください。`,
      ],
    ]),
  );
</script>

<main>
  <h1>ログイン</h1>
  <p class="muted">
    ログインすると、ほかの端末やブラウザでも同じ記録で遊べます。ゲストで遊んだ記録は引き継げます。
  </p>
  {#if error !== null}<p role="alert">
      {(label ? providerMessages.get(error) : undefined) ??
        messages.get(error) ??
        (label
          ? `${label} でのログインを完了できませんでした。もう一度お試しいただくか、ほかの方法でログインしてください。`
          : "ログインを完了できませんでした。もう一度お試しください。")}
    </p>
    {#if error === "signed_in"}
      <p><a href="/settings/account">設定のアカウント</a></p>
    {/if}
  {/if}
  <LoginButtons {providers} {returnTo} />
</main>

<style>
  main {
    max-width: var(--app-auth-width);
    margin-inline: auto;
    padding: var(--s6);
  }
  h1 {
    font-size: var(--fs-heading);
    margin: 0 0 var(--s4);
  }
  p {
    margin: 0 0 var(--s4);
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  [role="alert"] {
    color: var(--c-danger);
  }
  main > :global(form) {
    max-width: var(--app-drawer-width);
  }
  main :global(form button) {
    background: #fff;
    border-color: #747775;
    color: #1f1f1f;
  }
  main > :global(p:last-child) {
    margin: 0 0 var(--s4);
  }
</style>
