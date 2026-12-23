<script lang="ts">
  import type { GameIntro } from "#lib/server/games/intro.ts";

  let { intro }: { intro: GameIntro } = $props();
</script>

<section aria-labelledby="game-intro">
  <h2 id="game-intro">{intro.name}について</h2>
  <div class="panel">
    <p class="lead">{intro.lead}</p>
    <h3>よくある質問</h3>
    <div class="questions">
      {#each intro.questions as { question, answer } (question)}
        <details>
          <summary>{question}</summary>
          <p>
            {#each answer as segment}
              {#if typeof segment === "string"}
                {segment}
              {:else}
                <a href={segment.href}>{segment.text} <span aria-hidden="true">›</span></a>
              {/if}
            {/each}
          </p>
        </details>
      {/each}
    </div>
  </div>
</section>

<style>
  section {
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding-inline: var(--s4);
  }
  h2 {
    margin: 0 0 var(--s3);
    font-size: var(--fs-lobby-title);
  }
  .panel {
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    padding: var(--s4);
  }
  .lead {
    margin: 0;
    line-height: 1.7;
  }
  h3 {
    margin: var(--s5) 0 var(--s2);
    font-size: var(--fs-body);
  }
  .questions {
    border-top: var(--bw) solid var(--c-border);
  }
  details {
    border-bottom: var(--bw) solid var(--c-border);
  }
  summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
    min-height: 44px;
    font-weight: var(--fw-ui);
    cursor: pointer;
    list-style: none;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  summary::after {
    content: "";
    flex: none;
    width: var(--s2);
    height: var(--s2);
    border-right: var(--bw-strong) solid var(--c-muted);
    border-bottom: var(--bw-strong) solid var(--c-muted);
    transform: translateY(calc(-1 * var(--bw-strong))) rotate(45deg);
  }
  details[open] summary::after {
    transform: translateY(var(--bw-strong)) rotate(-135deg);
  }
  details p {
    margin: 0;
    padding-bottom: var(--s3);
    font-size: var(--fs-note);
    line-height: 1.7;
  }
  a {
    color: var(--c-accent-text);
    font-weight: var(--fw-ui);
  }
</style>
