<script lang="ts">
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import Avatar from "@tetraboard/ui/Avatar";
  import FitText from "@tetraboard/ui/FitText";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import type { RankingEntry } from "#lib/server/rating/ranking.ts";

  let {
    entry,
    own = false,
    linked = true,
  }: {
    entry: RankingEntry;
    own?: boolean;
    linked?: boolean;
  } = $props();
</script>

<svelte:element
  this={linked ? "a" : "div"}
  class="row"
  class:own
  aria-current={own ? "true" : undefined}
  href={linked ? `/users/${encodeURIComponent(entry.accountId)}` : undefined}
>
  <strong
    class="rank"
    class:first={entry.rank === 1}
    class:second={entry.rank === 2}
    class:third={entry.rank === 3}
  >
    {entry.rank}
  </strong>
  <span class="avatar">
    <Avatar premium={entry.player.premium} {...avatarImage(entry.player.avatar)} />
  </span>
  <span class="player">
    <FitText text={entry.player.name} wrap />
    <PremiumNameSuffix premium={entry.player.premium} />
    <span class="handle">{entry.player.handle ? `@${entry.player.handle}` : ""}</span>
  </span>
  <strong class="rating">{entry.rating}</strong>
</svelte:element>

<style>
  /* 順位の列は 3 桁が入る幅にそろえ、表の外の本人の行とアイコンの位置を合わせる。 */
  .row {
    display: grid;
    grid-template-columns:
      minmax(calc(var(--fs-count) * 2), max-content) var(--lobby-room-avatar)
      minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--s3);
    padding: var(--s2) var(--s4);
    color: inherit;
    text-decoration: none;
  }
  .row:focus-visible {
    outline-offset: calc(-1 * var(--bw-strong));
  }
  @media (hover: hover) and (pointer: fine) {
    a.row:hover .player {
      text-decoration: underline;
    }
  }
  .own {
    --card-bg: var(--c-own);
    background: var(--c-own);
  }
  .avatar {
    display: flex;
    --avatar-size: var(--lobby-room-avatar);
  }
  .rank,
  .rating {
    font-variant-numeric: tabular-nums;
    font-size: var(--fs-count);
  }
  .rank {
    display: grid;
    justify-self: center;
    place-items: center;
    min-inline-size: var(--lobby-room-avatar);
    block-size: var(--lobby-room-avatar);
    border-radius: var(--r-pill);
    color: var(--c-muted);
  }
  .rank:is(.first, .second, .third) {
    color: var(--c-text);
  }
  .first {
    background: var(--c-crown);
  }
  .second {
    background: var(--c-mypage-rank-2);
  }
  .third {
    background: var(--c-mypage-rank-3);
  }
  .player {
    min-width: 0;
    line-height: 1.25;
  }
  .handle {
    display: block;
    min-height: 1lh;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
</style>
