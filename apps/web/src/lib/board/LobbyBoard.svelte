<script lang="ts">
  import FitText from "@tetraboard/ui/FitText";
  import Trophy from "@tetraboard/ui/Trophy";
  import { boardTime } from "./time";
  import { boardTopicTitle } from "./topic";
  import type { BoardTopic } from "./types";

  // 一覧の行より軽い形にする。ロビーの初回 JS に入るため（写真 13 の形）。
  let { topics, now }: { topics: BoardTopic[]; now: number } = $props();
  const labels = { tournament: "大会", free: "自由", match: "対局" };
</script>

<section class="lobby-board" aria-labelledby="lobby-board">
  <div class="heading">
    <h2 id="lobby-board">掲示板</h2>
    {#if topics.length}<a class="link" href="/board">すべて見る ›</a>{/if}
  </div>
  {#if topics.length}
    <ul>
      {#each topics as topic (topic.number)}
        {@const time = topic.lastPostAt ?? topic.sortAt}
        <li>
          <a class:own={topic.mine} href={`/board/${topic.number}`}>
            <span class="title">
              <span class={["mark", topic.kind]}>
                {#if topic.kind === "tournament"}<Trophy />{/if}{labels[topic.kind]}
              </span>
              <strong>{boardTopicTitle(topic)}</strong>
            </span>
            <span class="byline">
              {#if topic.author}<span class="name"><FitText text={topic.author.name} /></span><span
                  aria-hidden="true"
                >
                  ·
                </span>{/if}
              <span class="replies">
                {#if topic.replies}<svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4 5h16v11h-9l-5 4v-4H4z" />
                  </svg>返信 {topic.replies}{:else}返信はまだ{/if}
              </span>
              <span aria-hidden="true">·</span>
              <time datetime={new Date(time).toISOString()}>{boardTime(time, now)}</time>
            </span>
          </a>
        </li>
      {/each}
    </ul>
    {#if topics.length === 1}<a class="link" href="/board/new">話題を作る ›</a>{/if}
  {:else}
    <a class="link" href="/board/new">掲示板で話題を作ってみませんか ›</a>
  {/if}
</section>

<style>
  .lobby-board {
    display: grid;
    gap: var(--s2);
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding: 0 var(--s4) var(--s8);
    font-variant-numeric: tabular-nums;
  }
  .heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--s2);
  }
  h2 {
    margin: 0;
    font-size: var(--fs-lobby-title);
  }
  .link {
    display: inline-flex;
    align-items: center;
    min-height: var(--board-touch);
    width: fit-content;
    color: var(--c-accent-text);
    font-size: var(--fs-note);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    overflow: clip;
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
  }
  li + li {
    border-top: var(--bw) solid var(--c-border);
  }
  a:not(.link) {
    display: grid;
    gap: var(--s1);
    min-height: var(--board-touch);
    padding: var(--s3) var(--s4);
    color: var(--c-text);
    text-decoration: none;
  }
  a:not(.link):hover {
    background: var(--c-surface-hover);
  }
  .own {
    background: var(--c-own);
  }
  .title {
    display: flex;
    align-items: baseline;
    gap: var(--s2);
  }
  strong {
    font-size: var(--fs-body);
    overflow-wrap: anywhere;
  }
  .byline {
    display: flex;
    align-items: center;
    gap: var(--s1);
    min-width: 0;
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .name {
    min-width: 0;
    font-weight: var(--fw-strong);
    --fit-base: var(--fs-small);
  }
  .mark {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--s1);
    padding: var(--bw-strong) var(--s2);
    border-radius: var(--r-chip);
    font-size: var(--fs-small);
    font-weight: var(--fw-strong);
    white-space: nowrap;
  }
  .free {
    background: var(--c-chip);
    color: var(--c-chip-text);
  }
  .match {
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
  }
  .tournament {
    background: color-mix(in srgb, var(--c-crown) 25%, var(--c-surface));
    color: var(--c-gold-text);
  }
  .replies {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
  }
  svg {
    width: var(--s4);
    height: var(--s4);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linejoin: round;
  }
  .replies,
  time {
    white-space: nowrap;
  }
</style>
