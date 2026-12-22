<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import { suspensionFeedbackHref } from "./context";
  import { suspensionDayMs, suspensionReasons, type Suspension } from "./options";
  import { suspensionUntil } from "./presentation";

  let {
    title,
    close,
    suspension,
    now,
  }: {
    title: string;
    close: () => void;
    suspension: Suspension | null;
    now: number;
  } = $props();
</script>

<Sheet label={title} {close} focusTarget="h2">
  <div class="body">
    <h2 tabindex="-1">{title}</h2>
    <p>運営が、このアカウントの利用を止めています。</p>
    {#if suspension}
      <dl>
        <div>
          <dt>理由</dt>
          <dd>{suspensionReasons[suspension.reason]}</dd>
        </div>
        <div>
          <dt>期間</dt>
          <dd>
            {suspensionUntil(suspension.endsAt)}
            {#if suspension.endsAt !== null}<small>
                あと {Math.max(0, Math.ceil((suspension.endsAt - now) / suspensionDayMs))} 日
              </small>{/if}
          </dd>
        </div>
      </dl>
    {/if}
    <div>
      <h3>止めている間にできないこと</h3>
      <p>対局、ルームを作る、チャット、名前・@ID・アイコンの変更、通報、退会</p>
    </div>
    <div>
      <h3>できること</h3>
      <p>観戦、棋譜や戦績を見る、設定、お気に入り、ログアウト、運営に伝える</p>
    </div>
    {#if suspension && suspension.endsAt !== null}
      <p class="note">期間が終わると、自動でまた使えるようになります。</p>
    {/if}
    <p class="note">まちがいだと思うときは、運営に伝えてください。</p>
  </div>
  <SheetActions>
    <Button href={suspensionFeedbackHref} variant="primary" onclick={close}>運営に伝える</Button>
    <Button onclick={close}>閉じる</Button>
  </SheetActions>
</Sheet>

<style>
  .body {
    display: grid;
    gap: var(--s3);
    padding-bottom: var(--s3);
  }
  h2,
  h3,
  p,
  dl,
  dd {
    margin: 0;
  }
  h2 {
    font-size: var(--fs-heading);
  }
  h3,
  dt,
  small,
  .note {
    color: var(--c-muted);
  }
  h3 {
    font-size: var(--fs-label);
  }
  dl {
    display: grid;
    gap: var(--s2);
    padding: var(--s3);
    border-radius: var(--r-chip);
    background: var(--c-row);
  }
  dl div {
    display: grid;
    grid-template-columns: 3em 1fr;
    gap: var(--s2);
  }
  dd {
    font-weight: var(--fw-strong);
  }
  small {
    display: inline-block;
    font-weight: normal;
  }
</style>
