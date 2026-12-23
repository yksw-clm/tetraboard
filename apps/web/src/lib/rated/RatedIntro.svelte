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
          {@const premium = (chair?.kind === "self" || chair?.kind === "other") && chair.premium}
          <div class="card" class:mine={chair.kind === "self"}>
            <Avatar
              {premium}
              kind={chair.kind === "cpu" ? "cpu" : "human"}
              {...avatarImage(chair.kind === "cpu" ? undefined : chair.avatar)}
            />
            <div class="identity">
              <strong>
                {chair.kind === "cpu" ? "CPU" : chairName(chair)}<PremiumNameSuffix {premium} />
              </strong>
              {#if rating}<RatingBadge {rating} />{/if}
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
    --card-bg: var(--c-row);
    display: grid;
    align-content: center;
    justify-items: center;
    gap: var(--s2);
    padding: var(--s3) var(--s2);
    border-radius: var(--r-panel);
    background: var(--c-row);
    --avatar-size: 56px;
  }
  .mine {
    --card-bg: var(--c-own);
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
      --card-bg: var(--c-row);
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      justify-items: start;
      text-align: start;
      --avatar-size: 40px;
    }
  }
</style>
