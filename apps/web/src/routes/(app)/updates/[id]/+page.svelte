<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import AnnouncementArticle from "#lib/announcements/AnnouncementArticle.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<PageMeta title={`${data.item.title} | TetraBoard`} description={data.description} noindex />

<main>
  <nav class="crumb" aria-label="パンくずリスト">
    <a href="/updates"><span aria-hidden="true">‹</span> お知らせ</a>
  </nav>
  <div class="card">
    <AnnouncementArticle {...data.item} heading="h1" />
  </div>
  <div class="back">
    <Button href="/updates">お知らせの一覧へ</Button>
  </div>
</main>

<style>
  main {
    max-width: var(--app-settings-width);
    margin-inline: auto;
    padding: var(--s3) var(--s4) var(--s8);
  }
  .crumb a {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    min-height: var(--control-sm);
    color: var(--c-accent-text);
    font-size: var(--fs-note);
    font-weight: var(--fw-ui);
    text-decoration: none;
  }
  .card {
    margin-top: var(--s2);
    padding: var(--s5) var(--s4) var(--s6);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  .back {
    display: flex;
    justify-content: center;
    margin-top: var(--s5);
  }
  @media (min-width: 1024px) {
    .card {
      padding: var(--s6) var(--s8) var(--s8);
    }
  }
</style>
