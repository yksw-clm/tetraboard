<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { adminTime } from "#lib/admin/presentation.ts";
  import { suspensionDayMs } from "#lib/suspension/options.ts";
  import type { AdminBoardBan } from "#lib/server/admin/board-bans.ts";
  import SuspendDialog from "./SuspendDialog.svelte";

  let {
    id,
    name,
    handle,
    ban,
    blocked,
    action,
  }: {
    id: string;
    name: string;
    handle: string | null;
    ban: AdminBoardBan | null;
    blocked: string | null;
    action: (action: "boardBan" | "boardUnban") => string;
  } = $props();

  let mode = $state<"suspend" | "change" | "unsuspend">();
  let active = $derived(ban?.active);
  let remaining = $derived(
    active?.endsAt == null || !ban ? null : Math.ceil((active.endsAt - ban.now) / suspensionDayMs),
  );
</script>

<section class="admin-panel panel" class:active aria-label="掲示板の投稿">
  {#if active}
    <div class="heading">
      <h2 class="badge">掲示板の投稿を停止中</h2>
      {active.endsAt === null ? "期限なし" : adminTime(active.endsAt, true) + " まで"}
      {#if remaining !== null}<span class="admin-muted">あと {remaining} 日</span>{/if}
    </div>
    <dl>
      <div>
        <dt>止めた人</dt>
        <dd>{active.adminId}・{adminTime(active.startsAt, true)}</dd>
      </div>
      {#if active.memo}<div>
          <dt>運営メモ</dt>
          <dd>{active.memo}</dd>
        </div>{/if}
    </dl>
  {:else}
    <div class="heading">
      <h2 class="admin-subheading">掲示板の投稿</h2>
      {#if !blocked}<p>
          止めていません <span class="admin-muted">
            （過去 1 年に {ban?.count ?? 0} 回）
          </span>
        </p>{/if}
    </div>
  {/if}

  {#if blocked}
    <p class="admin-muted">{blocked}</p>
  {:else if active}
    <div class="buttons">
      <Button onclick={() => (mode = "unsuspend")}>解除する…</Button>
      <Button onclick={() => (mode = "change")}>期間を変える…</Button>
    </div>
  {:else}
    <div>
      <Button variant="danger" onclick={() => (mode = "suspend")}>掲示板の投稿を止める…</Button>
    </div>
  {/if}
</section>

{#if mode && !blocked}
  <SuspendDialog
    {id}
    {name}
    {handle}
    board
    {mode}
    action={action(mode === "unsuspend" ? "boardUnban" : "boardBan")}
    close={() => (mode = undefined)}
  />
{/if}

<style>
  .panel {
    display: grid;
    gap: var(--s2);
    margin-bottom: var(--s3);
    overflow-wrap: anywhere;
  }
  .active {
    border-color: var(--c-danger-border);
    background: var(--c-danger-hover);
  }
  h2,
  p,
  dl,
  dd {
    margin: 0;
  }
  dl {
    display: grid;
    gap: var(--s1);
  }
  dl div {
    display: grid;
    gap: var(--s2);
    grid-template-columns: 5em minmax(0, 1fr);
  }
  dt {
    color: var(--c-muted);
  }
  dd {
    white-space: pre-wrap;
  }
  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--s1) var(--s3);
  }
  .badge {
    padding: var(--s1) var(--s2);
    border-radius: var(--r-chip);
    color: var(--c-danger);
    border: var(--bw) solid var(--c-danger-border);
    font-size: var(--fs-label);
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
</style>
