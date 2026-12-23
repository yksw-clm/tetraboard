<script lang="ts">
  import { page } from "$app/state";
  import type { LayoutProps } from "./$types";

  let { children, data }: LayoutProps = $props();
</script>

<header><strong>TetraBoard</strong> <span class="admin-badge">管理</span></header>
<div class="admin-shell">
  <nav aria-label="管理メニュー">
    <a href="/admin/reports" aria-current={page.route.id === "/admin/reports" ? "page" : undefined}>
      通報 <span class="count">{data.openCount}</span>
    </a>
    <a
      href="/admin/feedback"
      aria-current={page.route.id === "/admin/feedback" ? "page" : undefined}
    >
      フィードバック <span class="count">{data.newFeedbackCount}</span>
    </a>
    <a
      href="/admin/announcements"
      aria-current={page.url.pathname === "/admin/announcements" ||
      page.url.pathname.startsWith("/admin/announcements/")
        ? "page"
        : undefined}
    >
      お知らせ
    </a>
    <a
      href="/admin/tournaments"
      aria-current={page.url.pathname === "/admin/tournaments" ||
      page.url.pathname.startsWith("/admin/tournaments/")
        ? "page"
        : undefined}
    >
      大会
    </a>
    <a
      href="/admin/users"
      aria-current={page.url.pathname === "/admin/users" ||
      page.url.pathname.startsWith("/admin/users/")
        ? "page"
        : undefined}
    >
      ユーザー
    </a>
    <a href="/admin/board" aria-current={page.route.id === "/admin/board" ? "page" : undefined}>
      掲示板
    </a>
    <a href="/admin/images" aria-current={page.route.id === "/admin/images" ? "page" : undefined}>
      画像
    </a>
    <a href="/admin/numbers" aria-current={page.route.id === "/admin/numbers" ? "page" : undefined}>
      数字
    </a>
    {#if data.testErrorEnabled}
      <a
        href="/admin/test-error"
        aria-current={page.route.id === "/admin/test-error" ? "page" : undefined}
      >
        知らせの試験
      </a>
    {/if}
  </nav>
  <main>{@render children()}</main>
</div>

<style>
  header {
    display: flex;
    align-items: center;
    gap: var(--s3);
    height: 56px;
    padding-inline: var(--s6);
    border-bottom: var(--bw) solid var(--c-border);
    background: var(--c-surface);
  }
  .admin-badge,
  .count {
    padding: var(--s1) var(--s2);
    background: var(--c-chip);
    color: var(--c-chip-text);
    font-size: var(--fs-small);
  }
  .admin-badge {
    border-radius: var(--r-chip);
  }
  .count {
    border-radius: 999px;
  }
  .admin-shell {
    display: grid;
    grid-template-columns: 200px minmax(0, 1fr);
    min-height: calc(100dvh - 56px);
  }
  nav {
    display: flex;
    flex-direction: column;
    gap: var(--s1);
    padding: var(--s4) var(--s3);
    border-right: var(--bw) solid var(--c-border);
    background: var(--c-surface);
  }
  nav a {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--s2);
    padding: var(--s2) var(--s3);
    min-height: var(--control);
    border-radius: var(--r-button);
    color: var(--c-text);
    text-decoration: none;
  }
  @media (hover: hover) and (pointer: fine) {
    nav a:hover {
      background: var(--c-accent-soft);
    }
  }
  nav a[aria-current] {
    background: var(--c-accent-soft);
  }
  main {
    padding: var(--s6);
    min-width: 0;
  }
  @media (max-width: 1023px) {
    .admin-shell {
      display: block;
    }
    nav {
      flex-direction: row;
      flex-wrap: wrap;
      border-right: 0;
      border-bottom: var(--bw) solid var(--c-border);
      padding: var(--s2) var(--s4);
    }
    main {
      padding: var(--s4);
    }
  }
</style>
