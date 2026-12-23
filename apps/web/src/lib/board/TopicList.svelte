<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { untrack } from "svelte";
  import TopicRow from "./TopicRow.svelte";
  import { boardGameHref } from "./topic";
  import type { BoardTopicsResponse } from "./types";

  let { initial, game, now }: { initial: BoardTopicsResponse; game: string | null; now: number } =
    $props();
  let topics = $state(untrack(() => initial.topics));
  let nextBefore = $state(untrack(() => initial.nextBefore));
  let loading = $state(false);
  let failed = $state(false);

  async function more() {
    if (!nextBefore || loading) return;
    const query = new URLSearchParams({ before: nextBefore });
    if (game) query.set("game", game);
    loading = true;
    failed = false;
    try {
      const response = await fetch(`/api/board/topics?${query}`);
      if (!response.ok) throw new Error("board topics");
      const next = (await response.json()) as BoardTopicsResponse;
      const numbers = new Set(topics.map(({ number }) => number));
      topics = [...topics, ...next.topics.filter(({ number }) => !numbers.has(number))];
      nextBefore = next.nextBefore;
    } catch {
      failed = true;
    } finally {
      loading = false;
    }
  }
</script>

<div class="results">
  {#if topics.length}
    <ul class="board-panel">
      {#each topics as topic (topic.number)}
        <li><TopicRow {topic} {now} /></li>
      {/each}
    </ul>
  {:else if game}
    <p class="board-muted">この札の話題はまだありません</p>
  {/if}
  {#if nextBefore}
    {#if failed}<p class="board-field-error" role="alert">読み込めませんでした。</p>{/if}
    <Button onclick={more} disabled={loading}>{failed ? "再試行" : "もっと見る"}</Button>
  {/if}
  {#if topics.length < 5}
    <div class="board-empty">
      <strong>気になった対局や、ルールの質問を話題にしてみませんか</strong>
      <Button href={boardGameHref("/board/new", game)} size="small" class="board-small">
        話題を作る
      </Button>
    </div>
  {/if}
</div>

<style>
  .results {
    min-width: 0;
    display: grid;
    gap: var(--s3);
    align-content: start;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    overflow: clip;
  }
  li + li {
    border-top: var(--bw) solid var(--c-border);
  }
</style>
