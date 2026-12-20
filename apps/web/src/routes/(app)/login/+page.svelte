<script lang="ts">
  import LoginForm from "#lib/shell/LoginForm.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
</script>

<LoginForm providers={data.availableProviders} error={data.error} returnTo={data.returnTo} />
