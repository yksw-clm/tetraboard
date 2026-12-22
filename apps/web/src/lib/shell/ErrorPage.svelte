<script lang="ts">
  import Button from "@tetraboard/ui/Button";

  let { status, roomNotFound = false }: { status: number; roomNotFound?: boolean } = $props();
  const title = $derived(
    roomNotFound
      ? "ルームが見つかりません"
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
    {roomNotFound
      ? "ルームが終わったか、URL が違います。"
      : status === 404
        ? "URL が正しいか確認してください。"
        : status === 410
          ? "ロビーからゲームを選んで遊べます。"
          : "しばらくしてから、もう一度お試しください。"}
  </p>
  <Button href="/" variant="primary">ロビーへ</Button>
</main>

<style>
  main {
    padding: var(--s8) var(--s4);
    text-align: center;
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
