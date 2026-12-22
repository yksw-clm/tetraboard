<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  // oxlint-disable-next-line import/no-unassigned-import -- 管理画面の共通の枠。
  import "../admin.css";
</script>

<svelte:head><title>知らせの試験 | TetraBoard 管理</title></svelte:head>

<h1>知らせの試験</h1>
<div class="admin-panel">
  <p>
    押すと、ステージングでテスト用のエラーを 1
    件起こします。見張り「試験の知らせ」が届くかを確かめるために使います。
  </p>
  <form method="POST">
    <Button type="submit" variant="primary">テスト用のエラーを起こす</Button>
  </form>
</div>

<style>
  h1 {
    margin: 0 0 var(--s3);
  }
  p {
    margin: 0 0 var(--s3);
  }
</style>
