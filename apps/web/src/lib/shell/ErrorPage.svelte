<script lang="ts">
  import Button from "@tetraboard/ui/Button";

  let {
    status,
    roomNotFound = false,
    announcementNotFound = false,
    matchPublicId,
  }: {
    status: number;
    roomNotFound?: boolean;
    announcementNotFound?: boolean;
    matchPublicId?: string;
  } = $props();
  const title = $derived(
    matchPublicId
      ? "対局は終わりました"
      : roomNotFound
        ? "ルームが見つかりません"
        : announcementNotFound
          ? "お知らせが見つかりません"
          : status === 404
            ? "ページが見つかりません"
            : status === 410
              ? "このページはなくなりました"
              : "問題が起きました",
  );
</script>

<svelte:head><title>{title} | TetraBoard</title></svelte:head>

<main>
  <h1>{title}</h1>
  <p>
    {matchPublicId
      ? "ルームは閉じました。棋譜で結果と手順を見られます。"
      : roomNotFound
        ? "ルームが終わったか、URL が違います。"
        : announcementNotFound
          ? "非公開になったか、URL が違います。"
          : status === 404
            ? "URL が正しいか確認してください。"
            : status === 410
              ? "ロビーからゲームを選んで遊べます。"
              : "しばらくしてから、もう一度お試しください。"}
  </p>
  {#if matchPublicId}
    <div class="actions">
      <Button href={`/matches/${encodeURIComponent(matchPublicId)}`} variant="primary">
        棋譜を見る
      </Button>
      <Button href="/">ロビーへ</Button>
    </div>
  {:else if announcementNotFound}
    <Button href="/updates" variant="primary">お知らせの一覧へ</Button>
  {:else}
    <Button href="/" variant="primary">ロビーへ</Button>
  {/if}
</main>

<style>
  main {
    padding: var(--s8) var(--s4);
    text-align: center;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--s3);
  }
  h1 {
    margin: 0;
    font-size: var(--fs-lobby-title);
  }
  p {
    margin: var(--s3) 0 var(--s6);
    color: var(--c-muted);
    font-size: var(--fs-body);
  }
</style>
