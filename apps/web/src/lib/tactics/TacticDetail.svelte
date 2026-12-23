<script lang="ts">
  import FitText from "@tetraboard/ui/FitText";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import { MediaQuery } from "svelte/reactivity";
  import type { Tactic } from "@tetraboard/four-shogi/tactics-table";
  import ResultsBar from "#lib/mypage/ResultsBar.svelte";
  import { rate, resultBuckets } from "#lib/mypage/records.ts";
  import TacticBoard from "./TacticBoard.svelte";
  import { total, type TacticRecord } from "./data";

  let { tactic, record, close }: { tactic: Tactic; record: TacticRecord; close: () => void } =
    $props();
  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
  const games = $derived(total(record));
</script>

<Overlay label={tactic.name} {close} focusTarget=".tactic-detail">
  <section class="tactic-detail" tabindex="-1">
    <header>
      <h2><FitText text={tactic.name} wrap /></h2>
    </header>
    <div class="board"><TacticBoard {tactic} /></div>
    <p class="games">使った局 <b>{games}</b>局</p>
    <ResultsBar
      buckets={resultBuckets(4, "singles", (result) =>
        result === "draw" ? record.draws : (record.ranks[Number(result) - 1] ?? 0),
      )}
      legend={false}
    />
    <table>
      <tbody>
        {#each record.ranks as count, i (i)}
          <tr class:first={i === 0}>
            <th>{i + 1}位</th>
            <td><b>{count}</b>局</td>
            <td class="rate">{rate(count, games)}</td>
          </tr>
        {/each}
        {#if record.draws > 0}
          <tr>
            <th>引き分け</th>
            <td><b>{record.draws}</b>局</td>
            <td class="rate">{rate(record.draws, games)}</td>
          </tr>
        {/if}
      </tbody>
    </table>
    <p class="note">
      南から見た並びです。シングルスで、人どうしの対局、レート戦、大会で組んだ局を数えます。1
      局に同じ戦法は 1 回です。
    </p>
    <SheetActions>
      <div class="actions"><Button size="large" onclick={close}>閉じる</Button></div>
    </SheetActions>
  </section>
</Overlay>

<style>
  section {
    display: grid;
    gap: var(--s3);
  }
  section:focus {
    outline: none;
  }
  h2 {
    margin: 0;
    --fit-base: var(--fs-lobby-title);
  }
  .board {
    width: min(100%, var(--tactic-detail-board));
    justify-self: center;
  }
  .games {
    margin: 0;
    font-size: var(--fs-note);
    color: var(--c-muted);
  }
  .games b {
    color: var(--c-text);
    font-size: var(--fs-lobby-title);
  }
  table {
    border-collapse: collapse;
    font-size: var(--fs-note);
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    padding: var(--s1) var(--s2);
    border-bottom: var(--bw) solid var(--c-border);
    text-align: left;
  }
  th {
    font-weight: var(--fw-text);
    color: var(--c-muted);
    width: 4em;
    white-space: nowrap;
  }
  .rate {
    text-align: right;
    color: var(--c-muted);
  }
  .first th,
  .first b {
    color: var(--c-text);
    font-weight: var(--fw-strong);
  }
  .note {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .actions {
    display: grid;
  }
</style>
