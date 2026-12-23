<script lang="ts">
  import { page } from "$app/state";
  import AppLogo from "#lib/shell/AppLogo.svelte";
  import ErrorPage from "#lib/shell/ErrorPage.svelte";
</script>

<header><AppLogo /></header>
<ErrorPage
  status={page.status}
  roomNotFound={page.error?.roomNotFound}
  matchPublicId={page.error?.matchPublicId}
/>

<style>
  header {
    display: flex;
    justify-content: center;
    padding: var(--s4);
    background: var(--c-surface);
  }
</style>
