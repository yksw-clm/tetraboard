<script lang="ts">
  import { enhance } from "$app/forms";
  import Button from "@tetraboard/ui/Button";
  import { feedbackHref, feedbackStatuses, feedbackStatusLabels } from "#lib/admin/feedback.ts";
  import { adminTime, usersHref } from "#lib/admin/presentation.ts";
  import { feedbackKinds, suspensionFeedback } from "#lib/feedback/kinds.ts";
  import type { PageProps } from "./$types";
  // oxlint-disable-next-line import/no-unassigned-import -- 管理画面の共通の枠。
  import "../admin.css";

  let { data, form }: PageProps = $props();

  function kindLabel(kind: string) {
    if (kind === suspensionFeedback.value) return "利用停止";
    return feedbackKinds.find(({ value }) => value === kind)?.label ?? kind;
  }

  const checkAction = $derived(
    `?/check&${new URLSearchParams({
      status: data.status,
      ...(data.kind ? { kind: data.kind } : {}),
      ...(data.selected ? { id: data.selected.id } : {}),
    })}`,
  );
</script>

<svelte:head><title>フィードバック | TetraBoard 管理</title></svelte:head>

<h1>フィードバック</h1>
<nav class="tabs" aria-label="フィードバックの状態">
  {#each feedbackStatuses as status (status)}
    <a
      href={feedbackHref(status, data.kind)}
      aria-current={data.status === status ? "page" : undefined}
    >
      {feedbackStatusLabels[status]}{status === "new" ? ` ${data.newFeedbackCount}` : ""}
    </a>
  {/each}
</nav>
<nav class="tabs" aria-label="フィードバックの種類">
  <a href={feedbackHref(data.status)} aria-current={!data.kind ? "page" : undefined}>すべて</a>
  {#each [...feedbackKinds, { value: suspensionFeedback.value, label: "利用停止" }] as { value, label } (value)}
    <a
      href={feedbackHref(data.status, value)}
      aria-current={data.kind === value ? "page" : undefined}
    >
      {label}
    </a>
  {/each}
</nav>

{#if form?.message}
  <p class="error" role="alert">{form.message}</p>
{/if}

<div class="admin-grid">
  <section class="admin-panel" aria-label="フィードバックの一覧">
    {#if data.list.length === 0}
      <p class="admin-muted">フィードバックはありません。</p>
    {:else}
      <ul class="admin-list">
        {#each data.list as item (item.id)}
          <li>
            <a
              class="entry"
              href={feedbackHref(data.status, data.kind, item.id)}
              aria-current={data.selected?.id === item.id ? "true" : undefined}
            >
              <span class="admin-chip">{kindLabel(item.kind)}</span>
              <time class="admin-muted" datetime={new Date(item.created_at).toISOString()}>
                {adminTime(item.created_at)}
              </time>
              <span class="preview">{item.body}</span>
            </a>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="admin-panel" aria-label="フィードバックの詳細">
    {#if data.selected}
      {@const item = data.selected}
      <h2>{kindLabel(item.kind)}</h2>
      <time class="admin-muted" datetime={new Date(item.created_at).toISOString()}>
        {adminTime(item.created_at, true)}
      </time>
      <p class="body">{item.body}</p>
      <dl>
        <dt>送った人</dt>
        <dd>
          {item.member ? "ログイン" : "ゲスト"}
          <a href={usersHref(item.account_id)}>{item.account_id}</a>
        </dd>
        <dt>直前のページ</dt>
        <dd>{item.page ?? "—"}</dd>
        <dt>画面の大きさ</dt>
        <dd>{item.viewport ?? "—"}</dd>
        <dt>ブラウザ</dt>
        <dd>{item.user_agent ?? "—"}</dd>
      </dl>
      {#if data.status === "new"}
        <form method="POST" action={checkAction} use:enhance>
          <input type="hidden" name="id" value={item.id} />
          <Button type="submit" variant="primary">確認済みにする</Button>
        </form>
      {/if}
    {:else}
      <p class="admin-muted">一覧からフィードバックを選んでください。</p>
    {/if}
  </section>
</div>

<style>
  h1,
  h2 {
    margin: 0 0 var(--s3);
  }
  .tabs,
  .entry {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--s2);
  }
  .tabs {
    margin-bottom: var(--s4);
  }
  .tabs a {
    border-radius: var(--r-pill);
    padding: var(--s2) var(--s4);
    background: var(--c-surface);
    color: var(--c-text);
    text-decoration: none;
  }
  .entry {
    padding: var(--s2);
    border-radius: var(--r-button);
  }
  .tabs a[aria-current],
  .entry[aria-current] {
    background: var(--c-accent-soft);
  }
  @media (hover: hover) and (pointer: fine) {
    .tabs a:hover,
    .entry:hover {
      background: var(--c-accent-soft);
    }
  }
  .preview {
    flex-basis: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .body {
    padding: var(--s3);
    border-radius: var(--r-chip);
    background: var(--c-row);
    white-space: pre-wrap;
  }
  dl {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: var(--s2) var(--s3);
  }
  dt {
    color: var(--c-muted);
  }
  dd {
    margin: 0;
  }
  .error {
    color: var(--c-danger);
  }
</style>
