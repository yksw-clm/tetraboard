<script lang="ts">
  import { page } from "$app/state";
  import { enhance } from "$app/forms";
  import Button from "@tetraboard/ui/Button";
  import SuspendDialog from "#lib/admin/SuspendDialog.svelte";
  import Dialog from "@tetraboard/ui/Dialog";
  import {
    actionLabels,
    adminTime,
    boardBanActionDetail,
    gameName,
    reportStatuses,
    reportsHref,
    resetName,
    profileMessageActionDetail,
    statusLabels,
    suspensionActionDetail,
    targetLabels,
    usersHref,
  } from "#lib/admin/presentation.ts";
  import { stampText } from "#lib/chat/stamps.ts";
  import { avatarUrl } from "#lib/profile/avatars.ts";
  import { avatarKind, coverKind, imageKinds } from "#lib/images/kinds.ts";
  import ReportImage from "./ReportImage.svelte";
  import { deletedPlayerName } from "#lib/profile/rules.ts";
  import { reportReasonLabels } from "#lib/report/reasons.ts";
  import type { PageProps } from "./$types";
  // oxlint-disable-next-line import/no-unassigned-import -- 管理画面の共通の枠。
  import "../admin.css";

  let { data, form }: PageProps = $props();
  let busy = $state(false);
  const imageAction = { avatar: "resetAvatar", cover: "resetCover" } as const;
  let confirming = $state<
    "reset" | "resetPlayer" | "resetMessage" | (typeof imageAction)[keyof typeof imageAction]
  >();
  const confirmingImage = $derived(
    imageKinds.find((kind) => imageAction[kind.name] === confirming),
  );
  let suspensionPrompt = $state<{ target: string; mode: "suspend" | "change" | "unsuspend" }>();
  let boardBanPrompt = $state<string>();
  let deletePrompt = $state<string>();
  let chatPrompt = $state<{ target: string; hidden: boolean }>();
  const chatStates = {
    shown: "ルームに出ている",
    room_gone: "ルームが閉じて、発言はもうない",
    message_gone: "発言はもうルームにない",
    unknown: "ルームから読めなかった",
  };
  const topicKinds = { tournament: "大会", free: "自由", match: "対局" };
  const postStates = {
    author: "本人が消した",
    admin: "運営が消した",
    account_deleted: "退会で消えた",
  };
  const roomStatuses = { waiting: "待機中", playing: "対局中", finished: "終局後" };

  function actionUrl(action: string, target: string) {
    return `?/${action}&${new URLSearchParams({ status: data.status, target })}`;
  }
</script>

<svelte:head><title>通報 | TetraBoard 管理</title></svelte:head>

<h1>通報</h1>
<nav class="tabs" aria-label="通報の状態">
  {#each reportStatuses as status (status)}
    <a href={reportsHref(status)} aria-current={data.status === status ? "page" : undefined}>
      {statusLabels[status]}{status === "open" ? ` ${data.openCount}` : ""}
    </a>
  {/each}
</nav>

{#if page.url?.searchParams.get("seatRemovalFailed") === "1"}<p class="admin-note" role="status">
    ルームの席を外せませんでした。ユーザーのページで期間をもう一度保存すると、外し直します。
  </p>{/if}

{#if form?.message}
  <p class="error" role="alert">{form.message}</p>
{/if}

<div class="admin-grid">
  <section class="admin-panel" aria-label="通報の対象">
    {#if data.list.length === 0}
      <p class="admin-muted">通報はありません。</p>
    {:else}
      <ul class="admin-list">
        {#each data.list as item (`${item.kind}:${item.id}`)}
          {@const selected = data.selected?.kind === item.kind && data.selected.id === item.id}
          <li>
            <a
              class="target"
              href={reportsHref(data.status, item.kind, item.id)}
              aria-current={selected ? "true" : undefined}
            >
              <span class="target-title">
                <span class="admin-chip">{targetLabels[item.kind]}</span>
                <strong>
                  {item.currentName === deletedPlayerName
                    ? item.currentName
                    : item.name || item.currentName}
                </strong>
              </span>
              <span class="count admin-muted">
                <span class:members-present={item.members > 0}>
                  ログイン {item.members} 人
                </span>・ゲスト {item.guests} 人
              </span>
              <span class="context admin-muted">
                {#if item.kind === "board_post"}
                  {item.snapshot.body?.slice(0, 80)}・最新 {adminTime(item.createdAt)}
                {:else if item.kind === "account" && item.roomId === null}
                  プレイヤーページ・最新 {adminTime(item.createdAt)}
                {:else}
                  {gameName(item.gameId ?? "")}・ルーム {item.roomId}・最新 {adminTime(
                    item.createdAt,
                  )}
                {/if}
              </span>
            </a>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="admin-panel" aria-label="通報の詳細">
    {#if data.selected}
      {@const item = data.selected}
      {@const target = `${item.kind}:${item.id}`}
      {@const reportedCover = item.reports.find(
        (report) => report.reason === coverKind.reportReason && report.coverImage,
      )?.coverImage}
      <span class="admin-chip">{targetLabels[item.kind]}</span>
      <h2>{item.currentName ?? item.name}</h2>
      {#if item.kind === "board_post"}
        <p class="admin-muted">
          話題 {item.snapshot.topicId}・{item.snapshot.topicKind &&
            topicKinds[item.snapshot.topicKind]}・書き込み {item.snapshot.seq}
        </p>
        {#if item.boardAuthorId}
          <p>書いた人 <a href={usersHref(item.boardAuthorId)}>{item.boardAuthorId}</a></p>
        {/if}
      {:else if item.kind === "account" && item.roomId === null}
        <p class="admin-muted">プレイヤーページから</p>
      {:else}
        <p class="admin-muted">{gameName(item.gameId ?? "")}・ルーム {item.roomId}</p>
      {/if}
      {#if item.kind === "room_name" && item.snapshot.hostId}
        <p>ホスト <a href={usersHref(item.snapshot.hostId)}>{item.snapshot.hostId}</a></p>
      {:else if item.kind === "account"}
        <p>内部 ID <a href={usersHref(item.id)}>{item.id}</a></p>
      {:else if item.kind === "chat_message" && item.snapshot.playerId}
        <p>送った人 <a href={usersHref(item.snapshot.playerId)}>{item.snapshot.playerId}</a></p>
      {/if}
      <div class="snapshot">
        <strong>通報の時点の中身</strong>
        {#if item.kind === "board_post"}
          {#if item.snapshot.title}<p>題 {item.snapshot.title}</p>
          {:else if item.snapshot.seq !== 1 || item.boardPost?.topic_deleted_at != null}
            {#if item.boardPost?.topic_deleted_at != null}<p>話題の題 削除された話題</p>
            {:else if item.boardPost?.title}<p>話題の題 {item.boardPost.title}</p>{/if}
          {/if}
          <p class="message board-body">{item.snapshot.body}</p>
          {#if item.snapshot.createdAt !== undefined}
            <p>書いた時刻 {adminTime(item.snapshot.createdAt, true)}</p>
          {/if}
          <p>
            今の状態 {item.boardPost?.deleted_by
              ? postStates[item.boardPost.deleted_by]
              : item.boardPost
                ? "残っている"
                : "退会で消えた"}
          </p>
        {:else if item.kind === "room_name"}
          <div>
            {item.snapshot.name}・{item.snapshot.status && roomStatuses[item.snapshot.status]}
          </div>
        {:else}
          {#if item.name}<div>{item.name}</div>{/if}
          {#if item.roomId !== null}<div>
              {item.snapshot.roomName}・{item.snapshot.status &&
                roomStatuses[item.snapshot.status]}{item.snapshot.seat !== undefined
                ? `・席 ${item.snapshot.seat + 1}`
                : ""}
            </div>{/if}
          {#if item.kind === "chat_message"}
            <p class="message">
              {item.snapshot.stamp ? stampText(item.snapshot.stamp) : item.snapshot.text}
            </p>
            <p>
              今の状態 {item.chatMessageState?.kind === "hidden"
                ? `運営が伏せた（${adminTime(item.chatMessageState.hiddenAt, true)}）`
                : chatStates[item.chatMessageState?.kind ?? "unknown"]}
            </p>
          {/if}
        {/if}
        {#if item.kind === "account"}
          {@const avatar = item.currentAvatar}
          {@const images = [
            {
              kind: avatarKind,
              label: "アイコン",
              reported: item.snapshot.avatarImage,
              current: avatar?.kind === "image" ? avatar.id : null,
              preset: avatar?.kind === "preset" ? avatarUrl(avatar) : null,
            },
            {
              kind: coverKind,
              label: "カバー画像",
              reported: reportedCover,
              current: item.currentCover,
              preset: null,
            },
          ]}
          {#if item.snapshot.message !== undefined || item.currentMessage !== null}
            <div class="report-messages">
              <div>
                <strong>通報の時点のひとこと</strong>
                <div><bdi>{item.snapshot.message ?? "（なし）"}</bdi></div>
              </div>
              <div>
                <strong>今のひとこと</strong>
                <div><bdi>{item.currentMessage ?? "（なし）"}</bdi></div>
              </div>
            </div>
          {/if}
          {#each images as { kind, label, reported, current, preset } (kind.name)}
            {#if reported || current || preset}
              <div class="report-images">
                {#if reported}
                  <div>
                    <div>通報の時点</div>
                    <ReportImage {kind} id={reported} alt={`通報の時点の${label}`} />
                  </div>
                {/if}
                {#if current || preset}
                  <div>
                    <div>今の{label}</div>
                    {#if current}
                      <ReportImage {kind} id={current} alt={`今の${label}`} />
                    {:else if preset}
                      <img
                        class="avatar-preset"
                        src={preset}
                        alt={`今の${label}`}
                        width="64"
                        height="64"
                      />
                    {/if}
                  </div>
                {/if}
              </div>
            {/if}
          {/each}
        {/if}
      </div>
      <ul class="admin-list">
        {#each item.reports as report (report.id)}
          <li>
            {#if item.kind !== "room_name" && report.name && report.name !== item.name}<span>
                {report.name}
              </span>{/if}
            {#if report.avatarImage && report.avatarImage !== item.snapshot.avatarImage}
              <ReportImage id={report.avatarImage} alt="通報の時点のアイコン" size={32} />
            {/if}
            {#if report.reason === coverKind.reportReason && report.coverImage && report.coverImage !== reportedCover}
              <ReportImage kind={coverKind} id={report.coverImage} alt="通報の時点のカバー画像" />
            {/if}
            <span class="admin-chip">{reportReasonLabels[report.reason] ?? report.reason}</span>
            <time class="admin-muted" datetime={new Date(report.createdAt).toISOString()}>
              {adminTime(report.createdAt)}
            </time>
            {#if report.deleted}
              <span>{deletedPlayerName}</span>
            {:else}
              <a href={usersHref(report.accountId)}>
                {report.member ? "ログイン" : "ゲスト"}
                {report.accountId.slice(-4)}
              </a>
            {/if}
            {#if report.message !== undefined && report.message !== item.snapshot.message}
              <p class="profile-message">
                通報の時点のひとこと <bdi>{report.message ?? "（なし）"}</bdi>
              </p>
            {/if}
            {#if report.note}<p class="note">{report.note}</p>{/if}
          </li>
        {/each}
      </ul>

      {#if item.kind === "board_post"}
        {#if item.boardPost && item.boardPost.deleted_by === null}
          <Button variant="danger" onclick={() => (deletePrompt = target)}>書き込みを消す…</Button>
        {/if}
        {#if data.boardBan}
          {@const active = data.boardBan.state.active}
          {#if active}
            <p>
              掲示板の投稿を停止中・{active.endsAt === null
                ? "期限なし"
                : adminTime(active.endsAt, true) + " まで"}
            </p>
          {/if}
          <Button variant="danger" onclick={() => (boardBanPrompt = target)}>
            {active ? "期間を変える…" : "掲示板の投稿を止める…"}
          </Button>
          {#if boardBanPrompt === target}
            <SuspendDialog
              board
              id={data.boardBan.id}
              name={data.boardBan.name}
              handle={data.boardBan.handle}
              mode={active ? "change" : "suspend"}
              report={target}
              reportCount={data.status === "open" ? item.reports.length : undefined}
              action={actionUrl("boardBan", target)}
              close={() => (boardBanPrompt = undefined)}
            />
          {/if}
        {/if}
        {#if deletePrompt === target}
          <Dialog
            label="書き込みを消す"
            {busy}
            close={() => (deletePrompt = undefined)}
            focusTarget="h2"
          >
            <form
              method="POST"
              action={actionUrl("deleteBoardPost", target)}
              use:enhance={() => {
                busy = true;
                return async ({ update }) => {
                  try {
                    await update();
                  } finally {
                    busy = false;
                    deletePrompt = undefined;
                  }
                };
              }}
            >
              <h2 tabindex="-1">書き込みを消しますか？</h2>
              <input type="hidden" name="target" value={target} />
              <label for="delete-board-memo">運営メモ（任意・500 文字まで）</label>
              <textarea id="delete-board-memo" name="memo" rows="3"></textarea>
              <div class="buttons">
                <Button onclick={() => (deletePrompt = undefined)} disabled={busy}>戻る</Button>
                <Button type="submit" variant="danger" disabled={busy}>書き込みを消す</Button>
              </div>
            </form>
          </Dialog>
        {/if}
      {/if}

      {#if item.kind === "chat_message" && chatPrompt?.target === target}
        {@const hidden = chatPrompt.hidden}
        {@const label = hidden ? actionLabels.hide_chat_message : actionLabels.unhide_chat_message}
        <Dialog {label} {busy} close={() => (chatPrompt = undefined)} focusTarget="h2">
          <form
            method="POST"
            action={actionUrl(hidden ? "hideChatMessage" : "unhideChatMessage", target)}
            use:enhance={({ cancel }) => {
              if (busy) {
                cancel();
                return;
              }
              busy = true;
              return async ({ update }) => {
                try {
                  await update();
                } finally {
                  busy = false;
                  chatPrompt = undefined;
                }
              };
            }}
          >
            <h2 tabindex="-1">{hidden ? "この発言を伏せますか？" : "伏せるのをやめますか？"}</h2>
            <input type="hidden" name="target" value={target} />
            <p class="message">
              {item.snapshot.stamp ? stampText(item.snapshot.stamp) : item.snapshot.text}
            </p>
            {#if hidden}
              <p>
                ルームの全員の画面から、この発言が消えます。あとから入った人とつなぎ直した人にも出ません。
              </p>
              {#if data.status === "open"}
                <p>この発言への通報 {item.reports.length} 件を対応済みにします。</p>
              {/if}
            {:else}
              <p>ルームの全員の画面に、この発言がまた出ます。</p>
            {/if}
            <label for="chat-memo">運営メモ（任意）</label>
            <textarea id="chat-memo" name="memo" rows="3"></textarea>
            <div class="buttons">
              <Button onclick={() => (chatPrompt = undefined)} disabled={busy}>戻る</Button>
              <Button type="submit" variant={hidden ? "danger" : "default"} disabled={busy}>
                {label}
              </Button>
            </div>
          </form>
        </Dialog>
      {/if}

      {#if data.suspension && suspensionPrompt?.target === target}
        <SuspendDialog
          id={data.suspension.id}
          name={data.suspension.name}
          handle={data.suspension.handle}
          seats={data.suspension.seats}
          mode={suspensionPrompt.mode}
          initialReason={suspensionPrompt.mode === "change"
            ? data.suspension.state.active?.reason
            : undefined}
          report={target}
          reportCount={data.status === "open" ? item.reports.length : undefined}
          action={actionUrl(
            suspensionPrompt.mode === "unsuspend" ? "unsuspend" : "suspend",
            target,
          )}
          close={() => (suspensionPrompt = undefined)}
        />
      {/if}
      {#if data.status === "open"}
        {#key target}
          <form
            id="moderation-form"
            method="POST"
            action={actionUrl("resolve", target)}
            use:enhance={({ cancel }) => {
              if (busy) {
                cancel();
                return;
              }
              busy = true;
              return async ({ update }) => {
                try {
                  await update();
                } finally {
                  confirming = undefined;
                  busy = false;
                }
              };
            }}
          >
            <input type="hidden" name="target" value={target} />
            <label for="memo">運営メモ（任意）</label>
            <textarea id="memo" name="memo" rows="3"></textarea>
            <div class="buttons">
              <Button type="submit" variant="primary">対応済みにする</Button>
              <Button type="submit" formaction={actionUrl("dismiss", target)}>却下</Button>
              {#if item.chatMessageState?.kind === "shown"}
                <Button variant="danger" onclick={() => (chatPrompt = { target, hidden: true })}>
                  発言を伏せる…
                </Button>
              {/if}
              {#if data.suspension}
                {#if data.suspension.state.active}
                  <Button onclick={() => (suspensionPrompt = { target, mode: "unsuspend" })}>
                    解除する…
                  </Button>
                  <Button
                    variant="danger"
                    onclick={() => (suspensionPrompt = { target, mode: "change" })}
                  >
                    期間を変える…
                  </Button>
                {:else}
                  <Button
                    variant="danger"
                    onclick={() => (suspensionPrompt = { target, mode: "suspend" })}
                  >
                    利用を止める…
                  </Button>
                {/if}
              {/if}
              {#if item.kind === "room_name"}
                <Button variant="danger" onclick={() => (confirming = "reset")}>
                  ルーム名を戻す
                </Button>
              {:else if item.kind === "account" && item.reports.some(({ reason }) => reason === "inappropriate_name")}
                <Button variant="danger" onclick={() => (confirming = "resetPlayer")}>
                  名前を戻す
                </Button>
              {/if}
              {#if item.kind === "account"}
                {#if item.reports.some(({ reason }) => reason === "inappropriate_message")}
                  <Button variant="danger" onclick={() => (confirming = "resetMessage")}>
                    {actionLabels.reset_profile_message}
                  </Button>
                {/if}
                {#each imageKinds as kind (kind.name)}
                  {#if item.reports.some(({ reason }) => reason === kind.reportReason)}
                    <Button variant="danger" onclick={() => (confirming = imageAction[kind.name])}>
                      {actionLabels[kind.resetAction]}
                    </Button>
                  {/if}
                {/each}
              {/if}
            </div>
          </form>
          {#if confirming && (item.kind === "room_name" || item.kind === "account")}
            {@const resetLabel = confirmingImage
              ? actionLabels[confirmingImage.resetAction]
              : confirming === "resetPlayer"
                ? "名前を戻す"
                : confirming === "resetMessage"
                  ? actionLabels.reset_profile_message
                  : "ルーム名を戻す"}
            <Dialog
              {busy}
              label={resetLabel}
              close={() => (confirming = undefined)}
              focusTarget="h2"
            >
              <h2>
                {item.kind === "room_name"
                  ? `ルーム名を「${resetName(item.gameId ?? "")}」に戻しますか？`
                  : confirmingImage === coverKind
                    ? "カバー画像を外しますか？"
                    : confirmingImage === avatarKind
                      ? "アップロードされたアイコンを外し、用意した絵柄に戻しますか？"
                      : confirming === "resetMessage"
                        ? "ひとことを消しますか？"
                        : "名前を未設定に戻しますか？"}
              </h2>
              {#if item.kind === "account"}
                {#if confirming === "resetMessage"}
                  <p>
                    「不適切なひとこと」の通報だけを対応済みにします。ほかの理由の通報は残ります。本人は書き直せます。
                  </p>
                {:else}<p>
                    「{reportReasonLabels[
                      confirmingImage?.reportReason ?? "inappropriate_name"
                    ]}」の通報だけを対応済みにします。ほかの理由の通報は残ります。
                  </p>{/if}
              {/if}
              <div class="buttons">
                <Button onclick={() => (confirming = undefined)} disabled={busy}>戻る</Button>
                <Button
                  type="submit"
                  variant="danger"
                  form="moderation-form"
                  disabled={busy}
                  formaction={actionUrl(confirming, target)}
                >
                  {resetLabel}
                </Button>
              </div>
            </Dialog>
          {/if}
        {/key}
      {:else}
        {#if data.suspension?.state.active}
          <Button onclick={() => (suspensionPrompt = { target, mode: "unsuspend" })}>
            解除する…
          </Button>
        {/if}
        {#if item.chatMessageState?.kind === "shown"}
          <Button variant="danger" onclick={() => (chatPrompt = { target, hidden: true })}>
            発言を伏せる…
          </Button>
        {:else if item.chatMessageState?.kind === "hidden"}
          <Button onclick={() => (chatPrompt = { target, hidden: false })}>
            伏せるのをやめる…
          </Button>
        {/if}
        <h3 class="admin-subheading">対応の記録</h3>
        {#if item.actions.length === 0}<p class="admin-muted">対応の記録はありません。</p>{/if}
        <ul class="admin-list">
          {#each item.actions as action (action.id)}
            <li>
              <strong>{actionLabels[action.action]}</strong>
              <time class="admin-muted" datetime={new Date(action.created_at).toISOString()}>
                {adminTime(action.created_at, true)}
              </time>
              <div><a href={usersHref(action.admin_id)}>{action.admin_id}</a></div>
              {#if action.action === "board_ban" && action.detail}
                <p>{boardBanActionDetail(action.detail)}</p>
              {:else if action.action === "suspend" && action.detail}
                <div>{suspensionActionDetail(action.detail)}</div>
              {:else if action.action === "reset_display_name" && action.detail}
                <div>元の名前 {JSON.parse(action.detail).from ?? "未設定"}</div>
              {:else if action.action === "reset_profile_message" && action.detail}
                <div class="profile-message">
                  元のひとこと <bdi>
                    {profileMessageActionDetail(action.detail)}
                  </bdi>
                </div>
              {:else if imageKinds.some((kind) => kind.resetAction === action.action) && action.detail}
                <div>元の画像 ID 末尾 {JSON.parse(action.detail).image?.slice(-8) ?? "未設定"}</div>
              {/if}
              {#if action.memo}<p class="note">{action.memo}</p>{/if}
            </li>
          {/each}
        </ul>
      {/if}
    {:else}
      <p class="admin-muted">一覧から対象を選んでください</p>
    {/if}
  </section>
</div>

<style>
  h1,
  h2 {
    margin: 0 0 var(--s3);
  }
  h2 {
    margin-top: var(--s2);
  }
  .tabs,
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  .tabs {
    margin-bottom: var(--s4);
  }
  .tabs a {
    border-radius: 999px;
    padding: var(--s2) var(--s4);
    background: var(--c-surface);
    color: var(--c-text);
    text-decoration: none;
  }
  @media (hover: hover) and (pointer: fine) {
    .tabs a:hover,
    .target:hover {
      background: var(--c-accent-soft);
    }
  }
  .tabs a[aria-current],
  .target[aria-current] {
    background: var(--c-accent-soft);
  }
  .target {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--s1) var(--s3);
    padding: var(--s2);
    border-radius: var(--r-button);
  }
  .context {
    width: 100%;
  }
  .count {
    white-space: nowrap;
  }
  .members-present {
    color: var(--c-text);
    font-weight: var(--fw-strong);
  }
  .snapshot {
    background: var(--c-row);
    border-radius: var(--r-chip);
    padding: var(--s3);
  }
  .report-messages {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s3);
  }
  .report-messages,
  .profile-message {
    overflow-wrap: anywhere;
  }
  .report-images {
    display: flex;
    align-items: end;
    flex-wrap: wrap;
    gap: var(--s3);
    margin-top: var(--s2);
  }
  .avatar-preset {
    border-radius: 50%;
  }
  .message {
    margin: var(--s2) 0 0;
    overflow-wrap: anywhere;
  }
  .board-body,
  .note {
    white-space: pre-wrap;
  }
  .note {
    margin: var(--s2) 0 0;
  }
  .error {
    color: var(--c-danger);
  }
  form {
    margin-top: var(--s4);
  }
  textarea {
    display: block;
    min-height: var(--control);
    font: inherit;
    font-size: max(var(--input-font-size-min, 0px), var(--fs-body));
    width: 100%;
    margin-block: var(--s2) var(--s3);
    padding: var(--s2);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    resize: vertical;
  }
</style>
