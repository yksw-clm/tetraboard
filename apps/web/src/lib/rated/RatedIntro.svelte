<script lang="ts">
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import Avatar from "@tetraboard/ui/Avatar";
  import type { RatedRoomInfo } from "@tetraboard/realtime-api";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import { chairName, ratedIntroSeats, type Chair } from "#lib/room/presentation.ts";
  import RatingBadge from "./RatingBadge.svelte";

  let {
    gameName,
    chairs,
    order,
    ratings,
    seconds,
  }: {
    gameName: string;
    chairs: readonly Chair[];
    order: readonly number[];
    ratings: RatedRoomInfo["seats"];
    seconds: number;
  } = $props();
  const four = $derived(chairs.length === 4);
  const seatOrder = $derived(ratedIntroSeats(order, chairs.length));
</script>

<div class="backdrop">
  <section aria-label="対局者の紹介">
    <h2>レート戦・{gameName}{four ? "・シングルス" : ""}</h2>
    <div class="players" class:four>
      {#each seatOrder as seat, index (seat)}
        {@const chair = chairs[seat]}
        {@const rating = ratings[seat]}
        {#if chair && chair.kind !== "empty"}
          {@const name = chairName(chair)}
          {@const premium = (chair?.kind === "self" || chair?.kind === "other") && chair.premium}
          <div class="card" class:mine={chair.kind === "self"}>
            <Avatar
              ringSpace
              {premium}
              kind={chair.kind === "cpu" ? "cpu" : "human"}
              {...avatarImage(chair.kind === "cpu" ? undefined : chair.avatar)}
            />
            <div class="identity">
              <strong>
                {name}{#if chair.kind === "cpu" && !name.includes("CPU")}<span
                    class="visually-hidden"
                  >
                    （CPU）
                  </span>{/if}<PremiumNameSuffix {premium} />
              </strong>
              {#if rating}<RatingBadge {rating} />{/if}
              {#if chair.kind !== "cpu" && rating?.record}
                <span class="record">
                  <span>{rating.record.matches}局</span>
                  <span>{four ? "優勝" : "勝利"} {rating.record.wins}回</span>
                  {#if rating.record.knockouts !== undefined}<span>
                      撃破 {rating.record.knockouts}人
                    </span>{/if}
                </span>
              {/if}
            </div>
          </div>
        {/if}
        {#if !four && index === 0}<span class="versus">VS</span>{/if}
      {/each}
    </div>
    <p class="countdown" role="timer">
      {#key seconds}<strong>{seconds}</strong>{/key}
      <span>秒後に始まります</span>
    </p>
  </section>
</div>

<style>
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .backdrop {
    position: fixed;
    z-index: 5;
    /* 見出しの退出の操作は、紹介の間も押せるように覆わない。 */
    inset: var(--top-height, 0) 0 0;
    display: grid;
    place-items: safe center;
    overflow-y: auto;
    padding: var(--s3);
    background: rgb(0 0 0 / 45%);
  }
  section {
    display: grid;
    gap: var(--s3);
    width: min(100%, 520px);
    padding: var(--s4);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    text-align: center;
  }
  h2,
  .countdown {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .players {
    display: grid;
    gap: var(--s2);
  }
  .players.four {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-rows: 1fr;
  }
  .card {
    display: grid;
    align-content: center;
    justify-items: center;
    gap: var(--s1);
    padding: var(--s2);
    border-radius: var(--r-panel);
    background: var(--c-row);
    --avatar-size: 56px;
  }
  .mine {
    background: var(--c-own);
  }
  .identity {
    display: grid;
    justify-items: inherit;
    gap: var(--s1);
    min-width: 0;
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .identity strong {
    color: var(--c-text);
    font-size: var(--fs-body);
    line-height: 1.25;
    overflow-wrap: anywhere;
  }
  .record {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--s2);
    font-size: var(--fs-small);
    font-variant-numeric: tabular-nums;
  }
  .record span {
    white-space: nowrap;
  }
  .versus {
    color: var(--c-muted);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  .countdown {
    display: flex;
    justify-content: center;
    align-items: baseline;
    gap: var(--s2);
  }
  .countdown strong {
    color: var(--c-text);
    font-size: 32px;
    line-height: 1;
  }
  @media (prefers-reduced-motion: no-preference) {
    .countdown strong {
      animation: count-in 260ms var(--ease-enter) both;
    }
  }
  @keyframes count-in {
    from {
      transform: scale(1.18);
      opacity: 0.6;
    }
  }
  @media (height < 700px), (width < 480px) {
    .card {
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      justify-items: start;
      text-align: start;
      --avatar-size: 40px;
    }
  }
</style>
