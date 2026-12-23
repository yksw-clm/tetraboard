<script lang="ts">
  import PremiumPreview from "#lib/premium/PremiumPreview.svelte";
  import DetailedStatsView from "./DetailedStatsView.svelte";
  import { sampleNow, sampleStats } from "./sample.ts";
</script>

<PremiumPreview
  title="詳しい戦績は Premium で見られます。"
  body="相手ごと・先手と後手ごとの成績と、レートの全期間の推移を見られます。"
>
  {#snippet preview()}
    <div class="stats-sample">
      <DetailedStatsView stats={sampleStats} now={sampleNow} />
    </div>
  {/snippet}
</PremiumPreview>

<style>
  .stats-sample {
    max-height: 80svh;
    overflow: hidden;
  }
</style>
