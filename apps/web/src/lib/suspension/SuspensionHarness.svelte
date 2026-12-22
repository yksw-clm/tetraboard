<script lang="ts">
  import SuspensionAttempt from "./SuspensionAttempt.svelte";
  import SuspensionNotice from "./SuspensionNotice.svelte";
  import SuspensionBanner from "./SuspensionBanner.svelte";
  import type { Suspension } from "./options";

  let {
    suspension,
    attempt,
  }: { suspension: Suspension | null; attempt?: () => Promise<Response> } = $props();
</script>

<SuspensionNotice {suspension}>
  <SuspensionBanner />
  {#if attempt}<SuspensionAttempt {attempt} />{/if}
</SuspensionNotice>
