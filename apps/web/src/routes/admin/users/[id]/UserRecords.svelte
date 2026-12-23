<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import {
    actionLabels,
    adminTime,
    boardBanActionDetail,
    gameName,
    reportsHref,
    profileMessageActionDetail,
    statusLabels,
    suspensionActionDetail,
    targetLabels,
    userTabs,
    usersHref,
    type UserTab,
  } from "#lib/admin/presentation.ts";
  import { modeLabels } from "#lib/games/shared/mode.ts";
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import { resultLabel } from "#lib/mypage/records.ts";
  import { reportReasonLabels } from "#lib/report/reasons.ts";
  import type { AdminUser } from "#lib/server/admin/user-detail.ts";

  let { user, from, merged }: { user: AdminUser; from: string; merged: string | null } = $props();
  let content = $derived(user.content);
  const tabs = Object.keys(userTabs) as UserTab[];

  function tabHref(tab: UserTab, before?: string) {
    const query = new URLSearchParams({ tab });
    if (from) query.set("from", from);
    if (merged) query.set("merged", merged);
    if (before) query.set("before", before);
    return usersHref(user.id) + "?" + query;
  }

  function actionDetail(detail: string | null) {
    if (!detail) return null;
    try {
      const { from: previous, to } = JSON.parse(detail) as { from?: string | null; to?: string };
      return to ? `元の名前 ${previous ?? "未設定"} → ${to}` : `元の名前 ${previous ?? "未設定"}`;
    } catch {
      return null;
    }
  }
</script>

<section class="admin-panel records" aria-label="ユーザーの記録">
  <nav aria-label="ユーザーの記録">
    {#each tabs as tab (tab)}
      <a href={tabHref(tab)} aria-current={content.tab === tab ? "page" : undefined}>
        {userTabs[tab]} <small>{user.counts[tab]}</small>
      </a>
    {/each}
  </nav>
  {#if !content.rows.length}
    <p class="admin-muted">記録はありません。</p>
  {:else}
    <ul class="admin-list">
      {#if content.tab === "matches"}
        {#each content.rows as match (match.publicId)}
          {@const humans = match.opponents.filter((opponent) => opponent.kind === "human")}
          {@const cpus = match.opponents.length - humans.length}
          <li>
            <div class="meta">
              <strong>{gameName(match.gameId)}</strong>
              {#if lobbyGame(match.gameId)?.seats === 4}<span class="admin-chip">
                  {modeLabels[match.mode]}
                </span>{/if}
              {#if match.rated}<span class="admin-chip">レート戦</span>{/if}
              <strong class:win={match.result === "win" || match.result === 1}>
                {resultLabel(match.result)}
              </strong>
              <time class="admin-muted" datetime={new Date(match.endedAt).toISOString()}>
                {adminTime(match.endedAt)}
              </time>
              <a href={"/matches/" + encodeURIComponent(match.publicId)}>棋譜</a>
            </div>
            <div class="admin-muted opponents">
              <span>相手&nbsp;</span>
              {#each humans as opponent, index (opponent.seat)}<span>
                  {#if opponent.accountId}<a href={usersHref(opponent.accountId)}>
                      {opponent.name}
                    </a>{:else}{opponent.name}{/if}{index < humans.length - 1 || cpus ? "・" : ""}
                </span>{/each}{#if cpus}<span>CPU {cpus}</span>{/if}
            </div>
          </li>
        {/each}
      {:else if content.tab === "actions"}
        {#each content.rows as action (action.id)}
          {@const detail =
            action.action === "suspend"
              ? suspensionActionDetail(action.detail)
              : action.action === "board_ban"
                ? boardBanActionDetail(action.detail)
                : action.action === "reset_profile_message"
                  ? action.detail && `元のひとこと ${profileMessageActionDetail(action.detail)}`
                  : action.action === "delete_board_post"
                    ? null
                    : actionDetail(action.detail)}
          <li>
            <div class="meta">
              <strong>{actionLabels[action.action]}</strong>
              <span class="admin-chip">{targetLabels[action.target_kind]}</span>
              <span class="admin-muted">
                <time datetime={new Date(action.created_at).toISOString()}>
                  {adminTime(action.created_at)}
                </time>{"・通報 " + action.report_count + " 件・管理者"}
                <a href={usersHref(action.admin_id)}>{action.adminName}</a>
              </span>
            </div>
            {#if action.memo}<div class="admin-muted">メモ {action.memo}</div>{/if}
            {#if detail}<div class="admin-muted">{detail}</div>{/if}
          </li>
        {/each}
      {:else}
        {#each content.rows as report (report.id)}
          <li>
            <div class="meta">
              <span class="admin-chip">{targetLabels[report.target_kind]}</span>
              <span class="admin-chip">{reportReasonLabels[report.reason] ?? report.reason}</span>
              <time class="admin-muted" datetime={new Date(report.created_at).toISOString()}>
                {adminTime(report.created_at)}
              </time>
              <span class="admin-chip" class:open={report.status === "open"}>
                {statusLabels[report.status]}
              </span>
            </div>
            <div class="meta admin-muted">
              {#if content.tab === "received"}<span>通報した人 {report.reporter_kind}</span>{/if}
              {#if report.targetName}<span>対象 {report.targetName}</span>{/if}
              {#if report.room_name}<span>ルーム「{report.room_name}」</span>{/if}
              <a href={reportsHref(report.status, report.target_kind, report.target_id)}>
                通報を見る
              </a>
            </div>
          </li>
        {/each}
      {/if}
    </ul>
  {/if}
  {#if content.before || user.hasCursor}
    <div class="pagination">
      {#if content.before}<Button href={tabHref(content.tab, content.before)}>
          もっと見る
        </Button>{/if}
      {#if user.hasCursor}<Button href={tabHref(content.tab)} variant="ghost">
          最新に戻る
        </Button>{/if}
    </div>
  {/if}
</section>

<style>
  nav {
    display: flex;
    flex-wrap: wrap;
    border-bottom: var(--bw) solid var(--c-border);
    margin-bottom: var(--s3);
  }
  nav a {
    display: flex;
    gap: var(--s1);
    align-items: baseline;
    padding: var(--s2) var(--s3);
    border-bottom: var(--bw-strong) solid transparent;
    color: var(--c-muted);
    font-weight: var(--fw-strong);
    font-size: var(--fs-note);
    text-decoration: none;
  }
  nav a[aria-current] {
    color: var(--c-text);
    border-color: var(--c-accent);
  }
  small {
    font-size: var(--fs-small);
  }
  .meta,
  .pagination {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: var(--s1) var(--s2);
  }
  .opponents {
    display: flex;
    flex-wrap: wrap;
  }
  .opponents > span {
    white-space: nowrap;
  }
  .pagination {
    margin-top: var(--s3);
  }
  .win {
    color: var(--c-accent-text);
  }
  .open {
    color: var(--c-note-text);
    background: var(--c-note-bg);
  }
</style>
