<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  let { creating = false, next }: { creating?: boolean; next: string } = $props();
</script>

<div class="board-panel guest">
  <strong>{creating ? "話題を作るにはログインが要ります" : "書くにはログインが要ります"}</strong>
  <p class="board-muted">
    読むのはログインしなくてもできます。ゲストで遊んだ記録は、ログインすると引き継げます。
  </p>
  <Button variant="primary" href={`/login?returnTo=${encodeURIComponent(next)}`}>
    ログインする
  </Button>
</div>

<style>
  .guest {
    display: grid;
    justify-items: start;
    gap: var(--s2);
    padding: var(--s4);
  }
</style>
