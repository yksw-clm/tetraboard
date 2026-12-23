<script module lang="ts">
  import { lazy } from "#lib/sheet/lazy.ts";

  const suspensionSheet = lazy(() => import("./SuspensionSheet.svelte"));
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import { afterNavigate, invalidateAll } from "$app/navigation";
  import { setSuspensionNotice } from "./context";
  import type { Suspension } from "./options";
  import LazyMount from "#lib/sheet/LazyMount.svelte";

  let { suspension, children }: { suspension: Suspension | null; children: Snippet } = $props();
  let title = $state<string>();
  let now = $state(Date.now());
  let checkedEnd = $state<number>();

  $effect(() => {
    if (suspension) suspensionSheet.preload();
  });

  $effect(() => {
    const end = suspension?.endsAt;
    if (end == null || end === checkedEnd) return;
    let timer: ReturnType<typeof setTimeout>;
    function check(at: number) {
      const remaining = at - Date.now();
      if (remaining <= 0) {
        checkedEnd = at;
        void refresh();
      } else {
        timer = setTimeout(() => check(at), Math.min(remaining, 2_147_483_647));
      }
    }
    check(end);
    return () => clearTimeout(timer);
  });

  async function refresh() {
    try {
      await invalidateAll();
      if (!suspension) title = undefined;
      return true;
    } catch {
      return false;
    }
  }

  function show(heading = "いまは対局できません") {
    now = Date.now();
    title = heading;
  }

  setSuspensionNotice({
    get current() {
      return suspension;
    },
    show,
    async block(heading) {
      if (!suspension || !(await refresh()) || !suspension) return false;
      show(heading);
      return true;
    },
    rejected(heading) {
      show(heading);
      void refresh();
    },
  });

  afterNavigate(() => {
    title = undefined;
  });
</script>

{@render children()}
{#if title}
  <LazyMount load={suspensionSheet.load} failed={() => (title = undefined)}>
    {#snippet children({ default: SuspensionSheet })}
      <SuspensionSheet title={title!} {suspension} {now} close={() => (title = undefined)} />
    {/snippet}
  </LazyMount>
{/if}
