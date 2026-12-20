<script lang="ts">
  import type { ProviderId } from "#lib/auth.ts";
  import DiscordLogo from "./DiscordLogo.svelte";
  import GoogleLogo from "./GoogleLogo.svelte";
  import XLogo from "./XLogo.svelte";

  let { provider }: { provider: ProviderId } = $props();
  const logos = { google: GoogleLogo, discord: DiscordLogo, x: XLogo };
  const Logo = $derived(logos[provider]);
</script>

<Logo />
