<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 管理画面の共通の枠。
  import "../admin.css";
  import { enhance } from "$app/forms";
  import { untrack } from "svelte";
  import Button from "@tetraboard/ui/Button";
  import { adminTime } from "#lib/admin/presentation.ts";
  import AnnouncementArticle from "#lib/announcements/AnnouncementArticle.svelte";
  import {
    ANNOUNCEMENT_TITLE_MAX,
    ANNOUNCEMENT_BODY_MAX,
    announcementLength,
    announcementLobbyDate,
    announcementToday,
    defaultAnnouncementLobbyDate,
    maxAnnouncementLobbyDate,
  } from "#lib/announcements/input.ts";
  import { announcementKinds } from "#lib/announcements/kinds.ts";
  import type {
    AdminAnnouncement,
    AnnouncementFormErrors,
    AnnouncementFormValues,
  } from "#lib/server/admin/announcements.ts";

  let {
    initial,
    now,
    errors,
    item,
    latest,
    version,
    message,
    saved,
  }: {
    initial: AnnouncementFormValues;
    now: number;
    errors?: AnnouncementFormErrors;
    item?: AdminAnnouncement;
    latest?: AdminAnnouncement;
    version?: number;
    message?: string;
    saved?: boolean;
  } = $props();

  const values = $state(untrack(() => ({ ...initial })));
  let busy = $state(false);
  const current = $derived(latest ?? item);
  const storedUntil = $derived(current?.lobby_until ?? null);
  const storedDate = $derived(storedUntil === null ? "" : announcementLobbyDate(storedUntil));
  const today = $derived(announcementToday(now));
  const minDate = $derived(
    storedDate && values.lobbyDate === storedDate && storedDate < today ? storedDate : today,
  );
  const id = $props.id();
  const saveAction = "?/save";
</script>

<h1>{item ? "お知らせを直す" : "お知らせを作る"}</h1>
{#if saved && !errors && !message}<p role="status">保存しました。</p>{/if}
{#if current}
  <p class="admin-muted">
    最後に保存: <time datetime={new Date(current.updated_at).toISOString()}>
      {adminTime(current.updated_at, true)}
    </time>
  </p>
{/if}
{#if message}<p class="error" role="alert">{message}</p>{/if}

<div class="admin-grid editor">
  <form
    class="admin-panel"
    method="POST"
    action={saveAction}
    novalidate
    use:enhance={({ cancel }) => {
      if (busy) {
        cancel();
        return;
      }
      busy = true;
      return async ({ update }) => {
        try {
          await update({ reset: false });
        } finally {
          busy = false;
        }
      };
    }}
  >
    {#if version !== undefined}<input type="hidden" name="version" value={version} />{/if}
    <label for={id + "-title"}>タイトル</label>
    <input
      id={id + "-title"}
      name="title"
      bind:value={values.title}
      aria-describedby={id + "-title-note"}
    />
    <div id={id + "-title-note"} class="admin-muted">
      残り {ANNOUNCEMENT_TITLE_MAX - announcementLength(values.title)} 文字
      {#if errors?.title}<p class="error">{errors.title}</p>{/if}
    </div>

    <fieldset>
      <legend>種類</legend>
      <div class="choices">
        {#each Object.entries(announcementKinds) as [value, label] (value)}
          <label><input type="radio" name="kind" {value} bind:group={values.kind} /> {label}</label>
        {/each}
      </div>
      {#if errors?.kind}<p class="error">{errors.kind}</p>{/if}
    </fieldset>

    <label for={id + "-date"}>日付</label>
    <input
      id={id + "-date"}
      type="date"
      name="date"
      bind:value={values.date}
      aria-describedby={errors?.date ? id + "-date-error" : undefined}
    />
    {#if errors?.date}<p id={id + "-date-error"} class="error">{errors.date}</p>{/if}

    <label for={id + "-body"}>本文</label>
    <textarea
      id={id + "-body"}
      name="body"
      rows="8"
      bind:value={values.body}
      aria-describedby={id + "-body-note"}></textarea>
    <div id={id + "-body-note"} class="admin-muted">
      残り {ANNOUNCEMENT_BODY_MAX - announcementLength(values.body)} 文字
      {#if errors?.body}<p class="error">{errors.body}</p>{/if}
    </div>

    <fieldset>
      <legend>公開状態</legend>
      <div class="choices">
        <label>
          <input type="radio" name="published" value="0" bind:group={values.published} /> 非公開
        </label>
        <label>
          <input type="radio" name="published" value="1" bind:group={values.published} /> 公開
        </label>
      </div>
      {#if errors?.published}<p class="error">{errors.published}</p>{/if}
    </fieldset>

    <label>
      <input
        type="checkbox"
        name="showInLobby"
        bind:checked={values.showInLobby}
        onchange={(event) => {
          if (event.currentTarget.checked && !values.lobbyDate) {
            values.lobbyDate = defaultAnnouncementLobbyDate(now);
          }
        }}
      />
      ロビーの上に出す
    </label>
    {#if values.showInLobby}
      <label for={id + "-lobby-date"}>ロビーの期限</label>
      <input
        id={id + "-lobby-date"}
        type="date"
        name="lobbyDate"
        min={minDate}
        max={maxAnnouncementLobbyDate(now)}
        bind:value={values.lobbyDate}
        aria-describedby={errors?.lobbyDate ? id + "-lobby-error" : undefined}
      />
      {#if errors?.lobbyDate}<p id={id + "-lobby-error"} class="error">{errors.lobbyDate}</p>{/if}
    {/if}

    {#if values.published === "1" && current?.first_published_at == null}
      <p class="admin-note">保存すると、だれでも見られるようになります。</p>
    {/if}
    <div><Button variant="primary" type="submit" disabled={busy}>保存</Button></div>
  </form>

  <div class="previews">
    <section class="admin-panel" aria-label="表示の見本">
      <h2>表示の見本</h2>
      <AnnouncementArticle
        date={values.date}
        kind={values.kind}
        title={values.title}
        body={values.body}
      />
    </section>
    {#if latest}
      <section class="admin-panel" aria-label="いま保存されている内容">
        <h2>いま保存されている内容</h2>
        <AnnouncementArticle
          date={latest.date}
          kind={latest.kind}
          title={latest.title}
          body={latest.body}
        />
      </section>
    {/if}
  </div>
</div>

<style>
  form,
  .previews {
    display: grid;
    gap: var(--s3);
  }
  form {
    align-items: start;
  }
  fieldset {
    min-width: 0;
    margin: 0;
    border: 0;
    padding: 0;
  }
  legend {
    font-weight: var(--fw-strong);
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  textarea,
  input:is([type="date"], :not([type])) {
    width: 100%;
    min-width: 0;
    font: inherit;
    padding: var(--s2);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
  }
  p {
    margin: 0;
  }
  h1,
  h2,
  :global(.admin-muted):is(p),
  p[role] {
    margin: 0 0 var(--s3);
  }
  .error {
    color: var(--c-danger);
  }
  .editor {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  @media (max-width: 1023px) {
    .editor {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
