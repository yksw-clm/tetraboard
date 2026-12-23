<script lang="ts">
  import Avatar from "@tetraboard/ui/Avatar";
  import FitText from "@tetraboard/ui/FitText";
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import type { PlayerProfile } from "#lib/profile/players.ts";

  type Row = { rank: number; value: number; accountId: string; player: PlayerProfile };
  let {
    rows,
    label,
    unit,
    viewerId,
  }: { rows: Row[]; label: string; unit: string; viewerId: string | null } = $props();
</script>

{#snippet row(r: Row)}
  <tr
    class:own={r.accountId === viewerId}
    aria-current={r.accountId === viewerId ? "true" : undefined}
  >
    <td class="place">
      <strong
        class="rank"
        class:first={r.rank === 1}
        class:second={r.rank === 2}
        class:third={r.rank === 3}
      >
        {r.rank}
      </strong>
    </td>
    <td class="identity">
      <a class="player" href={`/users/${encodeURIComponent(r.accountId)}`}>
        <span class="avatar">
          <Avatar ringSpace premium={r.player.premium} {...avatarImage(r.player.avatar)} />
        </span>
        <span class="name">
          <FitText text={r.player.name} wrap /><PremiumNameSuffix premium={r.player.premium} />
        </span>
      </a>
    </td>
    <td class="value">
      <strong>{r.value}</strong>{#if unit}<small>{unit}</small>{/if}
    </td>
  </tr>
{/snippet}

<div class="panel">
  <table aria-label="上位100人">
    <thead>
      <tr>
        <th class="place" scope="col">順位</th>
        <th class="identity" scope="col">名前</th>
        <th class="value" scope="col" aria-sort="descending">{label}</th>
      </tr>
    </thead>
    <tbody>
      {#each rows as r (r.accountId)}{@render row(r)}{/each}
    </tbody>
  </table>
</div>

<style>
  .panel {
    border-radius: var(--r-panel);
    overflow: hidden;
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    /* 名前が長くても数の列を押し出さないよう、列の幅を決めて名前の列を残りにする。 */
    table-layout: fixed;
    font-variant-numeric: tabular-nums;
  }
  thead {
    background: var(--c-note-bg);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  tbody tr {
    border-block-start: var(--bw) solid var(--c-border);
  }
  th,
  td {
    padding: var(--s2) var(--s1);
    text-align: end;
    white-space: nowrap;
  }
  th:last-child,
  td:last-child {
    padding-inline-end: var(--s4);
  }
  .place {
    text-align: center;
    padding-inline-start: var(--s3);
    width: calc(var(--lobby-room-avatar) + var(--s3) + var(--s1));
  }
  .identity {
    white-space: normal;
    text-align: start;
  }
  .own {
    background: var(--c-own);
  }
  .rank {
    display: inline-grid;
    place-items: center;
    min-inline-size: var(--lobby-room-avatar);
    block-size: var(--lobby-room-avatar);
    border-radius: var(--r-pill);
    color: var(--c-muted);
    font-size: var(--fs-count);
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
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-width: 0;
    color: inherit;
    text-decoration: none;
    font-weight: var(--fw-strong);
  }
  .avatar {
    display: flex;
    flex: none;
    --avatar-size: var(--lobby-room-avatar);
  }
  .name {
    flex: 1;
    min-width: 0;
    line-height: 1.25;
  }
  .value {
    /* 4 桁と単位が入る幅。 */
    width: calc(3 * var(--fs-heading) + var(--s6));
    padding-inline-start: var(--s2);
  }
  .value strong {
    font-size: var(--fs-heading);
    line-height: 1.15;
  }
  .value small {
    margin-inline-start: var(--bw-strong);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
</style>
