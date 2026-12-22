<script lang="ts">
  import FitText from "@tetraboard/ui/FitText";
  import Trophy from "@tetraboard/ui/Trophy";
  import { isPlacement, placementGames } from "@tetraboard/rating/public";
  import type { RatingPoint } from "#lib/mypage/records.ts";
  import GameArt from "./GameArt.svelte";
  import type { LobbyGame } from "./catalog";

  let {
    game,
    href,
    favorite,
    onfavorite,
    rating,
    ratedList = false,
  }: {
    game: LobbyGame;
    href?: string;
    favorite: boolean;
    onfavorite: (event: MouseEvent) => void;
    rating?: Pick<RatingPoint, "rating" | "games">;
    /** 一覧のどれかのカードにレートがある。狭い画面で、どのカードも同じだけ詰める。 */
    ratedList?: boolean;
  } = $props();
  const placement = $derived(rating !== undefined && isPlacement(rating.games));
</script>

{#snippet content()}
  <div class="illustration" class:upcoming={!href}>
    <div class="art"><GameArt game={game.id} /></div>
    <span class="seats">{game.seats}人</span>
    {#if !href}<span class="badge">準備中</span>{/if}
  </div>
  <span
    class="name"
    class:rated-list={ratedList}
    class:with-rating={rating !== undefined}
    class:wide-rating={!placement && (rating?.rating ?? 0) >= 10000}
  >
    <FitText text={game.name} />
    {#if rating}
      {@const text = placement ? `${rating.games}/${placementGames}局` : rating.rating}
      <span class="rating" class:placement aria-hidden="true">
        <Trophy muted={placement} />{text}
      </span>
      <span class="rating-label">{placement ? "認定中" : "レート"} {text}</span>
    {/if}
  </span>
  {#if !href}<span class="note" class:rated-list={ratedList}>もうすぐ遊べます</span>{/if}
{/snippet}

<div class="wrap">
  {#if href}
    <a class="card" {href}>
      {@render content()}
    </a>
  {:else}
    <div class="card">{@render content()}</div>
  {/if}
  <button
    type="button"
    class="star"
    data-favorite-game={game.id}
    aria-pressed={favorite}
    aria-label={`${game.name}をお気に入りにする`}
    onclick={onfavorite}
  >
    <span class="star-disc">
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path
          d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"
          fill={favorite ? "currentColor" : "none"}
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linejoin="round"
        />
      </svg>
    </span>
  </button>
</div>

<style>
  .wrap {
    position: relative;
    height: 100%;
  }
  .card {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    text-align: left;
    padding: 0 0 var(--s3);
    border: 0;
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  a {
    color: inherit;
    text-decoration: none;
    transition:
      transform var(--dur-base) var(--ease-enter),
      box-shadow var(--dur-base) var(--ease-enter);
  }
  @media (hover: hover) and (pointer: fine) {
    a:hover {
      transform: translateY(var(--lift));
      box-shadow: var(--shadow-lift);
    }
  }
  a:active {
    transform: scale(var(--card-press-scale));
    box-shadow: var(--shadow-panel);
  }
  .illustration {
    position: relative;
    width: 100%;
    border-radius: var(--r-panel) var(--r-panel) 0 0;
    overflow: hidden;
  }
  .upcoming .art {
    filter: grayscale(0.85) opacity(0.65);
  }
  .seats,
  .badge {
    position: absolute;
    left: var(--s2);
    padding: calc(var(--s1) / 2) var(--s2);
    border-radius: var(--r-pill);
    font-size: var(--fs-small);
    font-weight: var(--fw-strong);
  }
  .seats {
    bottom: var(--s2);
    background: var(--c-surface);
  }
  .badge {
    top: var(--s2);
    background: var(--c-chip-text);
    color: var(--c-surface);
  }
  .name {
    display: flex;
    align-items: center;
    gap: var(--s1);
    padding: var(--s2) var(--s3) 0;
    --fit-base: var(--fs-lobby-game);
    line-height: var(--lobby-game-name-height);
  }
  .rating {
    display: flex;
    flex: none;
    align-items: center;
    gap: calc(var(--s1) / 2);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
    font-variant-numeric: tabular-nums;
    --trophy-size: var(--fs-note);
  }
  .rating.placement {
    color: var(--c-muted);
  }
  .rating-label {
    position: absolute;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
    overflow: hidden;
    white-space: nowrap;
  }
  .note {
    padding: 0 var(--s3);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .star {
    position: absolute;
    top: var(--s1);
    right: var(--s1);
    display: grid;
    place-items: center;
    width: var(--lobby-favorite-hit);
    height: var(--lobby-favorite-hit);
    padding: 0;
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--c-muted);
    cursor: pointer;
  }
  .star-disc {
    display: grid;
    place-items: center;
    width: var(--lobby-favorite-disc);
    height: var(--lobby-favorite-disc);
    border-radius: inherit;
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
    transition: transform var(--dur-fast) var(--ease-enter);
  }
  .star svg {
    width: var(--lobby-favorite-icon);
    height: var(--lobby-favorite-icon);
  }
  .star[aria-pressed="true"] {
    color: var(--c-crown);
  }
  .star:focus-visible {
    outline: none;
  }
  .star:focus-visible .star-disc {
    outline: var(--bw-strong) solid var(--focus-color);
    outline-offset: var(--bw-strong);
  }
  .star:active .star-disc {
    transform: scale(var(--press-scale));
  }
  /* 狭い画面で一覧にレートがあるときは、どのカードも名前の左を人数の札にそろえて詰め、右にレートの場所を空ける。 */
  @media (max-width: 420px) {
    .name.rated-list,
    .note.rated-list {
      padding-inline: var(--s2);
    }
    .name.with-rating {
      padding-inline-end: var(--s1);
    }
    /* 5 桁のときだけ、左もさらに詰める。 */
    .name.wide-rating {
      padding-inline-start: var(--s1);
    }
  }
</style>
