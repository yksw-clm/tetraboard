<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { invalidateAll } from "$app/navigation";
  let { close }: { close: () => void } = $props();
  let busy = $state(false);
  let failed = $state(false);
  async function logout() {
    if (busy) return;
    busy = true;
    failed = false;
    try {
      const response = await fetch("/api/session/logout", { method: "POST" });
      if (!response.ok) throw new Error("logout");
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
  <Button variant="ghost" onclick={logout} disabled={busy}>ログアウト</Button>
  {#if failed}<p role="alert">ログアウトできませんでした。</p>{/if}
</div>

<style>
  div :global(button) {
    width: 100%;
    text-align: start;
    padding-inline: var(--s2);
  }
  div :global(button:hover) {
    background: var(--c-row);
  }
  p {
    color: var(--c-danger);
    font-size: var(--fs-note);
    margin: var(--s1) 0;
  }
</style>
