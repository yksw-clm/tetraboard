<script lang="ts">
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import LoginForm from "#lib/shell/LoginForm.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
</script>

<PageMeta title="ログイン | TetraBoard" noindex />

<LoginForm
  providers={data.availableProviders}
  error={data.error}
  provider={data.provider}
  returnTo={data.returnTo}
/>
