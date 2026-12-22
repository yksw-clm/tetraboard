<script lang="ts">
  import { isSuspensionResponse, useSuspensionNotice } from "./context";

  let { attempt }: { attempt: () => Promise<Response> } = $props();
  const notice = useSuspensionNotice();

  async function act() {
    if (await notice?.block()) return;
    if (await isSuspensionResponse(await attempt())) notice?.rejected();
  }
</script>

<button type="button" onclick={act}>席に着く</button>
