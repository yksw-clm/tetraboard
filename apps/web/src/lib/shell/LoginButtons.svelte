<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { providerLabels, type ProviderId } from "#lib/auth.ts";
  import ProviderLogo from "./ProviderLogo.svelte";

  let { providers, returnTo }: { providers: ProviderId[]; returnTo: string } = $props();
</script>

{#each providers as provider (provider)}
  <form method="POST" action={`/api/auth/${provider}`}>
    <input type="hidden" name="returnTo" value={returnTo} />
    <Button type="submit" size="large">
      <ProviderLogo {provider} />
      {providerLabels[provider]} でログイン
    </Button>
  </form>
{:else}
  <p>いまはログインできません。</p>
{/each}

<style>
  form {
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
</style>
