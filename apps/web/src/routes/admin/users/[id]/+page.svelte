<script lang="ts">
  import { page } from "$app/state";
  import BoardBanPanel from "#lib/admin/BoardBanPanel.svelte";
  import SuspendPanel from "#lib/admin/SuspendPanel.svelte";
  import { userSearchHref } from "#lib/admin/presentation.ts";
  import UserInfo from "./UserInfo.svelte";
  import UserRecords from "./UserRecords.svelte";
  import type { PageProps } from "./$types";
  // oxlint-disable-next-line import/no-unassigned-import -- 管理画面の共通の枠。
  import "../../admin.css";

  let { data, form }: PageProps = $props();
  function suspensionAction(action: "suspend" | "unsuspend" | "boardBan" | "boardUnban") {
    const query = new URLSearchParams(page.url.search);
    query.delete("/suspend");
    query.delete("/unsuspend");
    query.delete("/boardBan");
    query.delete("/boardUnban");
    return `?/${action}&${query}`;
  }
</script>

<svelte:head><title>ユーザー | TetraBoard 管理</title></svelte:head>

<p class="back"><a href={userSearchHref(data.from)}>← ユーザーの検索へ</a></p>
{#if page.url.searchParams.get("seatRemovalFailed") === "1"}<p class="admin-note" role="status">
    ルームの席を外せませんでした。期間をもう一度保存すると、外し直します。
  </p>{/if}
{#if data.user.kind === "user"}
  {#if data.merged}<p class="admin-muted merged">
      統合元 <code>{data.merged}</code> から移りました
    </p>{/if}
  {#if form?.message}<p role="alert">{form.message}</p>{/if}
  {#key data.user.id}
    <SuspendPanel
      id={data.user.id}
      name={data.user.profile.name}
      handle={data.user.profile.handle}
      suspension={data.suspension}
      blocked={data.user.deleted
        ? "退会した人は止められません。"
        : data.user.recordOnly
          ? "旧版の記録だけの人は止められません。"
          : (data.suspension?.blocked ?? null)}
      seats={data.seats}
      action={suspensionAction}
    />
    <BoardBanPanel
      id={data.user.id}
      name={data.user.profile.name}
      handle={data.user.profile.handle}
      ban={data.boardBan}
      blocked={data.user.deleted
        ? "退会した人は止められません。"
        : data.user.recordOnly
          ? "旧版の記録だけの人は止められません。"
          : (data.boardBan?.blocked ?? null)}
      action={suspensionAction}
    />
  {/key}
  <div class="admin-grid">
    <UserInfo user={data.user} />
    <UserRecords user={data.user} from={data.from} merged={data.merged} />
  </div>
{:else}
  <h1>見つかりません</h1>
{/if}

<style>
  .back {
    margin: 0 0 var(--s3);
  }
  .merged {
    overflow-wrap: anywhere;
  }
</style>
