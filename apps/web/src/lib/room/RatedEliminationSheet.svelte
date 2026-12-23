<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import { MediaQuery } from "svelte/reactivity";

  let {
    gameName,
    rank,
    remaining,
    close,
    home,
    leaving = false,
  }: {
    gameName: string;
    rank?: number;
    remaining: number;
    close: () => void;
    /** 「ロビーへ」。席の人は退室してから移る（ADR 0162）。 */
    home: () => void;
    leaving?: boolean;
  } = $props();
  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
</script>

<Overlay label="脱落しました" {close} dismissOnBackdrop={false}>
  <section>
    <h2>脱落しました</h2>
    {#if rank !== undefined}<div class="rank">{rank}<small>位</small></div>{/if}
    <div class="notice">
      <strong>レートは、対局が終わると決まります</strong>
      <p>残りの {remaining} 人が指しています。観戦を続けると、終わったときに結果を出します。</p>
    </div>
    <p>
      {gameName}のレート戦には、この対局が終わってから並べます。ほかのゲームのレート戦には、すぐ並べます。
    </p>
    <SheetActions>
      <div class="actions">
        <Button size="large" variant="primary" onclick={close}>観戦を続ける</Button>
        <Button size="large" disabled={leaving} onclick={home}>ロビーへ</Button>
      </div>
    </SheetActions>
  </section>
</Overlay>

<style>
  section {
    display: grid;
    gap: var(--s3);
  }
  h2,
  p {
    margin: 0;
    color: var(--c-muted);
  }
  h2 {
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  p {
    font-size: var(--fs-note);
  }
  .rank {
    font-size: 44px;
    font-weight: var(--fw-strong);
    line-height: 1;
  }
  .rank small {
    font-size: 0.5em;
  }
  .notice {
    display: grid;
    gap: var(--s1);
    padding: var(--s3);
    border-radius: var(--r-panel);
    background: var(--c-row);
  }
  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--s2);
  }
</style>
