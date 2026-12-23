<script lang="ts">
  import { page } from "$app/state";
  import ErrorPage from "#lib/shell/ErrorPage.svelte";
</script>

<svelte:head><meta name="robots" content="noindex" /></svelte:head>

<ErrorPage status={page.status} announcementNotFound={page.status === 404} />
