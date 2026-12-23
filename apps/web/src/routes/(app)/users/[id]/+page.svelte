<script lang="ts">
  import PlayerRecords from "#lib/mypage/PlayerRecords.svelte";
  import PublicPlayerBand from "#lib/players/PublicPlayerBand.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<PageMeta
  title={`${data.player.name} | TetraBoard`}
  ogTitle="プレイヤー | TetraBoard"
  description="TetraBoard のプレイヤーのページです。戦績と最近の対局を見られます。"
  noindex
/>

<main>
  {#key data.mypage}
    <PublicPlayerBand
      cover={data.cover}
      player={data.player}
      message={data.player.message}
      createdAt={data.mypage.createdAt}
      total={data.mypage.total}
      own={data.own}
      playerId={data.player.id}
      viewerMember={data.viewerMember}
      canonicalUrl={data.canonicalUrl}
    />
    <PlayerRecords
      mypage={data.mypage}
      favoriteGames={data.player.favoriteGames}
      now={data.now}
      matchesUrl={`/api/users/${encodeURIComponent(data.player.id)}/matches`}
    />
  {/key}
</main>
