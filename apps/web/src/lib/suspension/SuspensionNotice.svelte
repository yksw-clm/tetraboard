<script lang="ts">
  import type { Snippet } from "svelte";
  import { afterNavigate, invalidateAll } from "$app/navigation";
  import { setSuspensionNotice } from "./context";
  import type { Suspension } from "./options";
  import SuspensionSheet from "./SuspensionSheet.svelte";

  let { suspension, children }: { suspension: Suspension | null; children: Snippet } = $props();
  let title = $state<string>();
  let now = $state(Date.now());
  let expired = $state<number>();
  const current = $derived(suspension && suspension.endsAt !== expired ? suspension : null);

  $effect(() => {
    const end = suspension?.endsAt;
    if (end == null || end === expired) return;
    let timer: ReturnType<typeof setTimeout>;
    function check(at: number) {
      const remaining = at - Date.now();
      if (remaining <= 0) {
        expired = at;
        title = undefined;
        void invalidateAll().catch(() => {});
      } else {
        timer = setTimeout(() => check(at), Math.min(remaining, 2_147_483_647));
      }
    }
    check(end);
    return () => clearTimeout(timer);
  });

  function show(heading = "いまは対局できません") {
    now = Date.now();
    title = heading;
  }

  setSuspensionNotice({
    get current() {
      return current;
    },
    show,
    block(heading) {
      if (!current || (current.endsAt !== null && current.endsAt <= Date.now())) return false;
      show(heading);
      return true;
    },
    rejected(heading) {
      show(heading);
      void invalidateAll().catch(() => {});
    },
  });

  afterNavigate(() => {
    title = undefined;
  });
</script>

{@render children()}
{#if title}<SuspensionSheet
    {title}
    suspension={current}
    {now}
    close={() => (title = undefined)}
  />{/if}
