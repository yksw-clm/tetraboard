<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";

  let { close }: { close: () => void } = $props();
  const title = "ホーム画面に追加して通知を受け取る";
  const Container = matchMedia("(min-width: 1024px)").matches ? Dialog : Sheet;
</script>

<Container label={title} {close} focusTarget="h2">
  <h2 tabindex="-1">{title}</h2>
  <ol>
    <li>画面の下の共有のボタン（四角から上向きの矢印）を押します。</li>
    <li>「ホーム画面に追加」を選び、「追加」を押します。</li>
    <li>ホーム画面の TetraBoard を開き、大会のページで「知らせる」を押します。</li>
  </ol>
  <p>
    ホーム画面から開くと、Safari
    とは別に開きます。ログインしている人は、もう一度ログインしてください。
  </p>
  <SheetActions>
    <Button variant="primary" size="large" onclick={close}>わかった</Button>
  </SheetActions>
</Container>

<style>
  h2 {
    margin: 0;
    font-size: var(--fs-heading);
  }
  ol {
    display: grid;
    gap: var(--s3);
    padding-inline-start: var(--s6);
  }
  li {
    padding-inline-start: var(--s1);
  }
  li::marker {
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
  p {
    color: var(--c-muted);
  }
</style>
