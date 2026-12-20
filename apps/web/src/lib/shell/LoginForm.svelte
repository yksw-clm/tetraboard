<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { providerLabels, type ProviderId } from "#lib/auth.ts";
  import GoogleLogo from "./GoogleLogo.svelte";
  let {
    providers,
    error,
    returnTo,
  }: { providers: ProviderId[]; error: string | null; returnTo: string } = $props();
  const messages = new Map([
    ["cancelled", "ログインをキャンセルしました。"],
    ["expired", "ログインの途中で時間が切れました。もう一度お試しください。"],
    ["signed_in", "ほかのアカウントでログインしています。ログアウトしてからお試しください。"],
  ]);
</script>

<svelte:head><title>ログイン | TetraBoard</title></svelte:head>
<main>
  <h1>ログイン</h1>
  <p class="muted">
    ログインすると、ほかの端末やブラウザでも同じ記録で遊べます。ゲストで遊んだ記録は引き継げます。
  </p>
  {#if error !== null}<p role="alert">
      {messages.get(error) ?? "ログインを完了できませんでした。もう一度お試しください。"}
    </p>{/if}
  {#each providers as provider (provider)}
    <form method="POST" action={`/api/auth/${provider}`} class:google={provider === "google"}>
      <input type="hidden" name="returnTo" value={returnTo} />
      <Button type="submit" size="large">
        {#if provider === "google"}<GoogleLogo />{/if}
        {providerLabels[provider]} でログイン
      </Button>
    </form>
  {:else}
    <p>いまはログインできません。</p>
  {/each}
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
  form {
    max-width: var(--app-drawer-width);
    margin-top: var(--s2);
  }
  form :global(button) {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--s2);
    width: 100%;
    font-size: var(--fs-body);
  }
  .google :global(button) {
    background: #fff;
    border-color: #747775;
    color: #1f1f1f;
  }
</style>
