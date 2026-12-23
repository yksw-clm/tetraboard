<script lang="ts">
  import { notifySessionEnded } from "#lib/session-signal.ts";
  import Button from "@tetraboard/ui/Button";
  import { invalidateAll } from "$app/navigation";
  let { close, busy = $bindable(false) }: { close: () => void; busy?: boolean } = $props();
  let failed = $state(false);
  async function logout() {
    if (busy) return;
    busy = true;
    failed = false;
    try {
      const response = await fetch("/api/session/logout", { method: "POST" });
      if (!response.ok) throw new Error("logout");
      notifySessionEnded();
      await invalidateAll();
      close();
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }
</script>

<div>
  <Button variant="menu" onclick={logout} disabled={busy}>ログアウト</Button>
  {#if failed}<p role="alert">ログアウトできませんでした。</p>{/if}
</div>

<style>
  p {
    color: var(--c-danger);
    font-size: var(--fs-note);
    margin: var(--s1) 0;
  }
</style>
