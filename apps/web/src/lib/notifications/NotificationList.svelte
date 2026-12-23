<script lang="ts">
  import Trophy from "@tetraboard/ui/Trophy";
  import type { Account } from "#lib/auth.ts";
  import AppIcon from "#lib/shell/AppIcon.svelte";
  import { notificationText, notificationTime } from "./text.ts";
  import type { NotificationItem } from "./types.ts";

  let { items, state }: { items: NotificationItem[]; state: Account["state"] } = $props();
  const labels = { announcement: "お知らせ", tournament: "大会", reply: "返信" };
  const now = Date.now();
</script>

{#if items.length === 0}
  <div class="empty">
    <span class="empty-bell"><AppIcon icon="bell" /></span>
    <p>まだ通知はありません。</p>
    <p class="hint">
      {#if state === "member"}
        運営のお知らせ、参加した大会の結果、あなたが作った話題への返信をここで知らせます。
      {:else}
        運営のお知らせと、参加した大会の結果をここで知らせます。
      {/if}
    </p>
  </div>
{:else}
  <ul>
    {#each items as item (item.id)}
      {@const { text, sub, href } = notificationText(item)}
      <li>
        <a {href} class:unread={item.unread}>
          <span class="kind {item.kind}">
            {#if item.kind === "tournament"}<Trophy />{:else}<AppIcon
                icon={item.kind === "reply" ? "feedback" : "updates"}
              />{/if}
          </span>
          <span class="body">
            <span class="text">{text}</span>
            <span class="meta">
              <span class="label">{labels[item.kind]}</span>
              {#if sub}<span>{sub}</span>{/if}
              <span class="time">{notificationTime(item.createdAt, now)}</span>
            </span>
          </span>
          {#if item.unread}<span class="dot" aria-label="未読"></span>{/if}
        </a>
      </li>
    {/each}
  </ul>
{/if}
{#if state !== "member"}
  <p class="note">掲示板の返信は、ログインして話題を作ると届きます。</p>
{/if}

<style>
  ul {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li + li {
    border-top: var(--bw) solid var(--c-border);
  }
  a {
    display: grid;
    grid-template-columns: var(--s8) 1fr auto;
    gap: var(--s3);
    align-items: start;
    padding: var(--s3) var(--s2);
    color: inherit;
    text-decoration: none;
  }
  a:hover {
    background: var(--c-surface-hover);
  }
  a.unread {
    background: var(--c-own);
  }
  .kind {
    display: grid;
    place-items: center;
    width: var(--s8);
    height: var(--s8);
    border-radius: 50%;
    --app-icon-size: 18px;
    --trophy-size: 20px;
  }
  .announcement {
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
  }
  .tournament {
    background: var(--c-note-bg);
  }
  .reply {
    background: var(--c-chip);
    color: var(--c-chip-text);
  }
  .body {
    display: grid;
    gap: var(--s1);
    min-width: 0;
  }
  .text {
    font-size: var(--fs-note);
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  .unread .text {
    font-weight: 700;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--s2);
    font-size: var(--fs-small);
    color: var(--c-muted);
  }
  .label {
    font-weight: 700;
  }
  .dot {
    width: var(--s2);
    height: var(--s2);
    margin-top: var(--s2);
    border-radius: 50%;
    background: var(--c-accent);
  }
  .empty {
    display: grid;
    justify-items: center;
    gap: var(--s2);
    padding: var(--s6) var(--s4);
    text-align: center;
  }
  .empty p {
    margin: 0;
    font-size: var(--fs-note);
  }
  .empty .hint {
    color: var(--c-muted);
    font-size: var(--fs-small);
    line-height: 1.5;
  }
  .empty-bell {
    color: var(--c-muted);
    --app-icon-size: var(--s8);
  }
  .note {
    margin: var(--s2) 0 0;
    font-size: var(--fs-small);
    color: var(--c-muted);
    text-align: center;
  }
</style>
