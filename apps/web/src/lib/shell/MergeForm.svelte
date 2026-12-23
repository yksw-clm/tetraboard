<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { goto } from "$app/navigation";
  import { notifyAccount } from "#lib/session-signal.ts";
  /** 確かめたあとに移る先。サーバーが同じサイトのパスに絞って渡す。 */
  let { returnTo = "/" }: { returnTo?: string } = $props();
  let busy = $state(false);
  let failed = $state(false);

  async function decide(method: "POST" | "DELETE") {
    if (busy) return;
    busy = true;
    failed = false;
    try {
      const response = await fetch("/api/account/merge", { method });
      if (!response.ok) throw new Error("merge");
      // 引き継ぎを決める時点では、もうログイン先の本人に切り替わっている。
      notifyAccount(null);
      await goto(returnTo, { invalidateAll: true });
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }
</script>

<main>
  <h1>ゲストの記録を引き継ぎますか</h1>
  <p>このブラウザでゲストとして遊んだ記録（棋譜と戦績）を、ログインしたアカウントに移します。</p>
  <p class="muted">
    引き継いだあと、ゲストに戻ることはできません。参加中のルームがあれば、そのルームの席はゲストのまま残り、操作できなくなります。
  </p>
  <div class="actions">
    <Button variant="primary" disabled={busy} onclick={() => decide("POST")}>引き継ぐ</Button>
    <Button disabled={busy} onclick={() => decide("DELETE")}>引き継がない</Button>
  </div>
  {#if failed}<p role="alert">引き継げませんでした。もう一度お試しください。</p>{/if}
  <p class="muted">
    引き継がないときは、ゲストの記録はこのアカウントとは別のまま残り、このブラウザからは入れなくなります。
  </p>
</main>

<style>
  main {
    max-width: var(--app-auth-width);
    margin-inline: auto;
    padding: var(--s6);
  }
  h1 {
    font-size: var(--fs-heading);
    margin: 0 0 var(--s4);
  }
  p {
    margin: 0 0 var(--s4);
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
    margin: var(--s6) 0 var(--s4);
  }
  [role="alert"] {
    color: var(--c-danger);
  }
</style>
