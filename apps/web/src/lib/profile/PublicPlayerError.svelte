<script lang="ts">
  import { page } from "$app/state";
  import Button from "@tetraboard/ui/Button";
  import ErrorPage from "#lib/shell/ErrorPage.svelte";
  import { deletedPlayerMessage } from "#lib/profile/public-player-copy.ts";
  const deleted = $derived(page.status === 404 && page.error?.message === deletedPlayerMessage);
</script>

<svelte:head>
  <meta name="robots" content="noindex" />
  {#if deleted}<title>プレイヤー | TetraBoard</title>{/if}
</svelte:head>

{#if deleted}
  <main>
    <h1>{deletedPlayerMessage}</h1>
    <Button href="/" variant="primary">ロビーへ</Button>
  </main>
{:else}
  <ErrorPage status={page.status} />
{/if}

<style>
  main {
    padding: var(--s8) var(--s4);
    text-align: center;
  }
  h1 {
    margin: 0 0 var(--s6);
    font-size: var(--fs-lobby-title);
  }
</style>
