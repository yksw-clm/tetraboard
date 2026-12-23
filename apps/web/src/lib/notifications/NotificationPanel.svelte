<script lang="ts">
  import { onNavigate } from "$app/navigation";
  import { onMount } from "svelte";
  import type { Account } from "#lib/auth.ts";
  import NotificationList from "./NotificationList.svelte";
  import type { NotificationList as List } from "./types.ts";

  let {
    state: accountState,
    seen,
    close,
  }: { state: Account["state"]; seen: () => void; close: () => void } = $props();
  let items = $state<List["items"]>([]);
  let status = $state<"loading" | "ready" | "failed">("loading");
  const controller = new AbortController();

  async function load() {
    status = "loading";
    try {
      const response = await fetch("/api/notifications", { signal: controller.signal });
      if (!response.ok) throw new Error("Notification list");
      const data: List = await response.json();
      if (controller.signal.aborted) return;
      items = data.items;
      if (data.through !== null) {
        const marked = await fetch("/api/notifications/seen", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ through: data.through }),
        });
        if (!marked.ok) throw new Error("Notification seen");
      }
      seen();
      if (!controller.signal.aborted) status = "ready";
    } catch {
      if (!controller.signal.aborted) status = "failed";
    }
  }

  onMount(() => {
    void load();
    return () => controller.abort();
  });
  onNavigate(() => close());
</script>

<div class="panel">
  <div class="head"><h2>通知</h2></div>
  <div class="scroll">
    {#if status === "loading"}
      <p class="status" role="status">読み込み中…</p>
    {:else if status === "failed"}
      <p class="status" role="alert">通知を読み込めませんでした。</p>
      <button type="button" class="retry" onclick={load}>もう一度</button>
    {:else}
      <NotificationList {items} state={accountState} />
    {/if}
  </div>
  <div class="foot">
    <a href="/updates">お知らせの一覧</a>
    {#if accountState !== "none"}<a href="/settings/notifications">通知の設定</a>{/if}
  </div>
</div>

<style>
  .panel {
    display: grid;
    gap: var(--s2);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: var(--s8);
    padding-inline: var(--s2);
  }
  h2 {
    margin: 0;
    font-size: var(--fs-count);
  }
  .status {
    margin: var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .retry {
    border: 0;
    background: none;
    padding: var(--s1) var(--s2);
    color: var(--c-accent-text);
    font: inherit;
    font-size: var(--fs-label);
    font-weight: 700;
    cursor: pointer;
  }
  .scroll {
    max-height: var(--notification-scroll, none);
    overflow-y: auto;
  }
  .foot {
    display: flex;
    justify-content: space-between;
    gap: var(--s3);
    padding: var(--s2) var(--s2) 0;
    border-top: var(--bw) solid var(--c-border);
    font-size: var(--fs-label);
  }
  .foot a {
    color: var(--c-accent-text);
    font-weight: 700;
    text-decoration: none;
  }
</style>
