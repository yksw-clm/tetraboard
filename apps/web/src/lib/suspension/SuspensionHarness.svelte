<script lang="ts">
  import SuspensionNotice from "./SuspensionNotice.svelte";
  import SuspensionBanner from "./SuspensionBanner.svelte";
  import type { Suspension } from "./options";

  let { suspension }: { suspension: Suspension | null } = $props();
</script>

<SuspensionNotice {suspension}>
  <SuspensionBanner />
</SuspensionNotice>
