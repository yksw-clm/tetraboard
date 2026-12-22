<script lang="ts">
  import { premiumInfoPath } from "#lib/advantage/access.ts";
  import DetailedStatsView from "./DetailedStatsView.svelte";
  import { sampleNow, sampleStats } from "./sample.ts";
</script>

<div class="upsell">
  <div class="preview" aria-hidden="true" inert>
    <DetailedStatsView stats={sampleStats} now={sampleNow} />
  </div>
  <div class="message">
    <p><strong>詳しい戦績は Premium で見られます。</strong></p>
    <p>相手ごと・先手と後手ごとの成績と、レートの全期間の推移を見られます。</p>
    <a href={premiumInfoPath}>Premium について</a>
    <p class="sample-note">画面は見本です。</p>
  </div>
</div>

<style>
  .upsell {
    position: relative;
    overflow: hidden;
    padding: var(--s4);
  }
  .preview {
    max-height: 80svh;
    overflow: hidden;
    filter: blur(var(--stats-preview-blur));
    opacity: 0.8;
    mask-image: linear-gradient(black 85%, transparent);
    pointer-events: none;
    user-select: none;
  }
  .message {
    position: absolute;
    inset: var(--s8) var(--s4) auto;
    max-width: var(--stats-preview-card-width);
    margin-inline: auto;
    padding: var(--s4);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-lift);
    font-size: var(--fs-note);
  }
  p {
    margin: 0 0 var(--s2);
  }
  .sample-note {
    margin: var(--s2) 0 0;
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  a {
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
</style>
