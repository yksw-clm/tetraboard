<script lang="ts">
  import { onImageError } from "@tetraboard/ui/Avatar";
  import { badgeArtSrc, badgePlate, badgePlateFontScale } from "./art.ts";
  import { badgeDefs, type BadgeGameId, type BadgeKind, type BadgeTier } from "./catalog.ts";

  let {
    gameId,
    kind,
    tier,
    count,
    size,
  }: {
    gameId: BadgeGameId;
    kind: BadgeKind;
    tier: BadgeTier;
    count?: number;
    size: number;
  } = $props();

  const name = $derived(badgeDefs(gameId).find((def) => def.kind === kind)?.name ?? "");
  const stars = $derived(tier ? `★${tier}` : "未獲得");
  // 累計の数は★3 の絵のプレートに重ねる。小さい絵（知らせの 40px など）では出さない。
  const plate = $derived(
    tier === 3 && count !== undefined && size >= 48 ? badgePlate(gameId, kind) : undefined,
  );
  const digits = $derived(String(count ?? ""));
  const src = $derived(badgeArtSrc(gameId, kind, tier));
  // 読めなかった絵を控える。★が変われば別の絵なので、また読みにいく。
  let failedSrc = $state<string>();
  const failed = $derived(failedSrc === src);
</script>

<span
  class="badge"
  class:unearned={tier === 0}
  class:failed
  style:--size={size + "px"}
  aria-hidden="true"
>
  {#if failed}
    <span class="fallback"><span>{name}</span><span>{stars}</span></span>
  {:else}
    <img
      {src}
      alt={`${name} ${stars}`}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      draggable="false"
      {@attach onImageError(() => (failedSrc = src))}
    />
    {#if plate}
      <span
        class="plate"
        style:left={plate.x + "%"}
        style:top={plate.y + "%"}
        style:width={plate.width + "%"}
        style:font-size={badgePlateFontScale(plate, digits.length) * size + "px"}
      >
        {digits}
      </span>
    {/if}
  {/if}
</span>

<style>
  .badge {
    position: relative;
    display: inline-block;
    flex: none;
    width: var(--size);
    height: var(--size);
    vertical-align: middle;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    user-select: none;
  }
  .unearned img {
    filter: grayscale(1);
    opacity: 0.35;
  }
  .plate {
    position: absolute;
    transform: translate(-50%, -50%);
    color: var(--c-badge-plate-text);
    font-weight: var(--fw-strong);
    line-height: 1;
    text-align: center;
    text-shadow: var(--shadow-badge-plate-text);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  /* 絵が読めなかったときも、種類と★の数は文字で分かるようにする。 */
  .fallback {
    display: grid;
    place-content: center;
    width: 100%;
    height: 100%;
    border: var(--bw) solid var(--c-border);
    border-radius: 50%;
    background: var(--c-row);
    color: var(--c-text);
    font-size: calc(var(--size) * 0.19);
    font-weight: var(--fw-strong);
    line-height: 1.15;
    text-align: center;
    overflow: hidden;
  }
  .unearned .fallback {
    color: var(--c-muted);
  }
</style>
