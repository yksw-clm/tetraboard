<script lang="ts">
  import { enhance } from "$app/forms";
  import { untrack } from "svelte";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import { adminTime, gameName } from "#lib/admin/presentation.ts";
  import {
    suspensionEnd,
    suspensionPeriods,
    suspensionReasons,
    type SuspensionPeriod,
    type SuspensionReason,
  } from "#lib/suspension/options.ts";

  let {
    id,
    name,
    handle,
    seats,
    close,
    action,
    mode = "suspend",
    initialReason = "",
    report,
    reportCount,
  }: {
    id: string;
    name: string;
    handle: string | null;
    seats: { game_id: string }[];
    close: () => void;
    action: string;
    mode?: "suspend" | "change" | "unsuspend";
    initialReason?: SuspensionReason | "";
    report?: string;
    reportCount?: number;
  } = $props();

  let period: SuspensionPeriod = $state("7d");
  let reason = $state(untrack(() => initialReason));
  let busy = $state(false);
  let message = $state("");
  const memoId = $props.id();
  const periods = Object.keys(suspensionPeriods) as SuspensionPeriod[];
  const openedAt = Date.now();
  let end = $derived(suspensionEnd(period, openedAt));
  let games = $derived(seats.map((room) => gameName(room.game_id)).join("、"));
  let label = $derived(
    mode === "unsuspend"
      ? "利用停止を解除する"
      : mode === "change"
        ? "期間を変える"
        : "利用を止める",
  );
</script>

<Dialog {label} {close} {busy} focusTarget="h2">
  <form
    method="POST"
    {action}
    use:enhance={({ cancel }) => {
      if (busy) {
        cancel();
        return;
      }
      busy = true;
      message = "";
      return async ({ result, update }) => {
        try {
          if (result.type === "failure") {
            const text = result.data?.message;
            message = typeof text === "string" ? text : "操作を完了できませんでした。";
          } else {
            await update();
            close();
          }
        } finally {
          busy = false;
        }
      };
    }}
  >
    <input type="hidden" name="accountId" value={id} />
    {#if report}<input type="hidden" name="target" value={report} />{/if}
    <h2 tabindex="-1">
      「{name}」{#if handle}<small>@{handle}</small>{/if}の{mode === "unsuspend"
        ? "利用停止を解除しますか？"
        : mode === "change"
          ? "利用停止の期間を変えますか？"
          : "利用を止めますか？"}
    </h2>
    {#if mode !== "unsuspend"}
      <fieldset>
        <legend>期間</legend>
        <div class="choices">
          {#each periods as value (value)}
            <label>
              <input type="radio" name="period" {value} bind:group={period} />
              {suspensionPeriods[value].label}
            </label>
          {/each}
        </div>
        <p class="muted">{end === null ? "期限なし" : adminTime(end) + " に自動で解けます"}</p>
      </fieldset>
      <fieldset>
        <legend>理由（本人に見せます）</legend>
        <div class="reasons">
          {#each Object.entries(suspensionReasons) as [value, text] (value)}
            <label>
              <input type="radio" name="reason" {value} bind:group={reason} required />
              {text}
            </label>
          {/each}
        </div>
      </fieldset>
    {/if}
    <label class="memo" for={memoId}>運営メモ（任意・500 文字まで）</label>
    <textarea id={memoId} name="memo" rows="2"></textarea>
    {#if mode === "suspend"}
      <div class="effect">
        <strong>止めるとすぐに</strong>
        <ul>
          <li>
            ルームを作る、席に着く、チャット、名前・@ID・アイコンの変更、通報、退会ができなくなります
          </li>
          <li>
            {seats.length
              ? `いま席のあるルーム ${seats.length} つ（${games}）は、本人が退室したことになります`
              : "いま席のあるルームはありません"}
          </li>
          {#if reportCount !== undefined}<li>
              この対象の通報 {reportCount} 件を対応済みにします
            </li>{/if}
        </ul>
      </div>
    {:else if mode === "change" && (seats.length || reportCount !== undefined)}
      <div class="effect">
        <strong>保存するとすぐに</strong>
        <ul>
          {#if seats.length}<li>
              いま席のあるルーム {seats.length} つ（{games}）は、本人が退室したことになります
            </li>{/if}
          {#if reportCount !== undefined}<li>
              この対象の通報 {reportCount} 件を対応済みにします
            </li>{/if}
        </ul>
      </div>
    {/if}
    {#if message}<p role="alert">{message}</p>{/if}
    <div class="buttons">
      <Button onclick={close} disabled={busy}>戻る</Button>
      <Button
        type="submit"
        variant={mode === "unsuspend" ? "primary" : "danger"}
        disabled={busy || (mode !== "unsuspend" && !reason)}
      >
        {mode === "suspend"
          ? suspensionPeriods[period].submit
          : mode === "change"
            ? suspensionPeriods[period].change
            : "解除する"}
      </Button>
    </div>
  </form>
</Dialog>

<style>
  form,
  fieldset {
    display: grid;
    gap: var(--s3);
  }
  h2,
  p,
  fieldset {
    margin: 0;
  }
  h2 {
    font-size: var(--fs-heading);
    overflow-wrap: anywhere;
  }
  small,
  .muted {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  fieldset {
    min-width: 0;
    border: 0;
    padding: 0;
  }
  legend,
  .memo {
    font-weight: var(--fw-strong);
  }
  .choices,
  .buttons {
    display: flex;
    gap: var(--s2);
    flex-wrap: wrap;
  }
  .reasons {
    display: grid;
    gap: var(--s1) var(--s2);
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 13em), 1fr));
  }
  textarea {
    font: inherit;
    padding: var(--s2);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    width: 100%;
  }
  .effect {
    padding: var(--s3);
    background: var(--c-note-bg);
    color: var(--c-note-text);
    border-radius: var(--r-chip);
    font-size: var(--fs-note);
  }
  ul {
    margin: var(--s1) 0 0;
    padding-inline-start: 1.3em;
  }
  .buttons {
    justify-content: flex-end;
  }
</style>
